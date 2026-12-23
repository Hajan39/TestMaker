import { expect, test, type Page } from '@playwright/test'

/** A drawing made in the browser, so the test needs no file in the repository. */
async function drawing(page: Page): Promise<Buffer> {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 800
    canvas.height = 400
    const context = canvas.getContext('2d')!
    context.fillStyle = '#cfe8ff'
    context.fillRect(0, 0, 800, 400)
    context.fillStyle = '#7fb069'
    context.fillRect(100, 80, 300, 240)
    context.fillStyle = '#d98e73'
    context.fillRect(400, 80, 300, 240)
    return canvas.toDataURL('image/png').split(',')[1]!
  })
  return Buffer.from(base64, 'base64')
}

async function newTopic(page: Page, name: string): Promise<string> {
  const create = async (kind: string, title: string, parentId?: string) => {
    const response = await page.request.post('/api/library', { data: { kind, name: title, parentId } })
    expect(response.ok()).toBe(true)
    return ((await response.json()) as { id: string }).id
  }
  const gradeId = await create('grade', '7. ročník', await create('subject', `E2E OBRÁZKY ${Date.now()}`))
  return create('topic', name, gradeId)
}

test('a map with numbered places: upload, number, label, and find it in the topic', async ({ page }) => {
  const topicId = await newTopic(page, 'Mapa')
  await page.goto(`/topics/${topicId}`)
  await page.getByRole('button', { name: 'Napsat otázku' }).click()
  await page.getByTestId('new-question-form').getByLabel('Typ', { exact: true }).click()
  await page.getByRole('option', { name: 'Popis obrázku' }).click()

  // Without an image the form says what is missing.
  await page.getByRole('button', { name: 'Uložit', exact: true }).click()
  await expect(page.getByText('Přidej obrázek, který mají žáci popsat.')).toBeVisible()

  await page.getByRole('button', { name: 'Přidat obrázek' }).click()
  await page.getByLabel('Soubor s obrázkem').setInputFiles({ name: 'mapa.png', mimeType: 'image/png', buffer: await drawing(page) })
  await expect(page.getByTestId('image-cropper')).toBeVisible()
  await page.getByRole('button', { name: 'Použít obrázek' }).click()

  const picture = page.getByTestId('label-image')
  await expect(picture.getByRole('img')).toBeVisible()
  const box = (await picture.boundingBox())!
  await picture.click({ position: { x: box.width * 0.3, y: box.height * 0.5 } })
  await page.getByLabel('Co je pod číslem 1').fill('Čechy')
  await picture.click({ position: { x: box.width * 0.7, y: box.height * 0.5 } })
  await page.getByLabel('Co je pod číslem 2').fill('Morava')
  await page.getByRole('button', { name: 'Číslo 2 v obrázku' }).press('ArrowRight')
  await page.getByLabel('Dát žákům popisy na výběr').click()
  await page.getByRole('button', { name: 'Uložit', exact: true }).click()
  await expect(page.getByTestId('new-question-form')).toBeHidden()

  const saved = page.getByRole('img', { name: 'obrázek' })
  await expect(saved).toBeVisible()
  await expect.poll(() => saved.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(800)
})

test('a picture added to an ordinary question, cropped by dragging', async ({ page }) => {
  const topicId = await newTopic(page, 'Pokus')
  await page.goto(`/topics/${topicId}`)
  await page.getByRole('button', { name: 'Napsat otázku' }).click()
  await page.getByTestId('new-question-form').getByLabel('Typ', { exact: true }).click()
  await page.getByRole('option', { name: 'Krátká odpověď' }).click()
  await page.getByLabel('Zadání').fill('Co ukazuje obrázek?')
  await page.getByLabel('Správná odpověď').fill('pokus')
  await page.getByRole('button', { name: 'Přidat obrázek' }).click()
  await page.getByLabel('Soubor s obrázkem').setInputFiles({ name: 'pokus.png', mimeType: 'image/png', buffer: await drawing(page) })
  const cropper = page.getByTestId('image-cropper')
  await expect(cropper).toBeVisible()
  const box = (await cropper.boundingBox())!
  await page.mouse.move(box.x + 10, box.y + 10)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 4, box.y + box.height - 10, { steps: 4 })
  await page.mouse.up()
  await page.getByRole('button', { name: 'Použít výřez' }).click()
  await expect(page.getByTestId('question-image')).toBeVisible()
  await page.getByLabel('Popisek pod obrázkem').fill('Obr. 1')
  await page.getByRole('button', { name: 'Uložit', exact: true }).click()
  await expect(page.getByTestId('new-question-form')).toBeHidden()
  const saved = page.getByRole('img', { name: 'obrázek' })
  await expect(saved).toBeVisible()
  // The cut is taller than wide, the drawing was twice as wide as tall.
  await expect.poll(() => saved.evaluate((element: HTMLImageElement) => element.naturalHeight / element.naturalWidth)).toBeGreaterThan(1)
})
