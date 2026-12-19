/**
 * The protection layers as a photo sees them. Protected and plain PDFs are
 * rasterized at print resolution and go through simulated photos
 * (`support/photo.ts`): a whole page, crops of a question, a small detail, a
 * tilt, a keystone perspective, dim uneven light and JPEG compression. Each
 * photo is measured:
 *
 * - the protection pattern stays visible in every crop,
 * - text keeps its contrast against the protection ink — the pupil reads it,
 * - the QR modules still read as encoded where the QR is in the frame.
 *
 * With `RENDER_SAMPLES=1` every photo lands in `test/tmp/ochrana/`. OCR is a
 * separate script (`scripts/ocr-protection.ts`): Tesseract downloads its
 * language data, which an ordinary test run must not depend on.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { qrModules, qrSize } from '../src/pdf/protection'
import { mm } from '../src/pdf/styles'
import { BUILT_IN_TEMPLATES } from '../src/schema/builtInTemplates'
import type { RenderableTest } from '../src/schema/test'
import { makeItems, makeTemplate, makeTest, makeWorksheetItems } from './fixtures'
import {
  PHOTOS,
  PROTECTION,
  measure,
  onPaper,
  photograph,
  qrBox,
  qrModuleErrors,
  rasterize,
  renderPdf,
  testProps,
  type Canvas,
} from './support/photo'

const OUT = resolve(import.meta.dirname, 'tmp', 'ochrana')
const SAVE = Boolean(process.env.RENDER_SAMPLES)
if (SAVE) mkdirSync(OUT, { recursive: true })
function save(name: string, image: Canvas) {
  if (SAVE) writeFileSync(resolve(OUT, `${name}.png`), image.toBuffer('image/png'))
}

describe('protection layers in photos', () => {
  let plain: Canvas
  let guarded: Canvas

  beforeAll(async () => {
    const props = testProps()
    plain = (await rasterize(await renderPdf(props))).canvas
    guarded = (await rasterize(await renderPdf({ ...props, protection: PROTECTION }))).canvas
    save('papir-bez-ochrany', plain)
    save('papir-s-ochranou', guarded)
  }, 60_000)

  for (const shot of PHOTOS) {
    it(`${shot.name}: the pattern shows, text keeps its contrast`, async () => {
      const a = await photograph(plain, shot)
      const b = await photograph(guarded, shot)
      save(`${shot.name}-bez-ochrany`, a.image)
      save(`${shot.name}-s-ochranou`, b.image)
      const result = measure(a.image, b.image, qrBox(b.map, makeTemplate('klasicka').config.page))
      console.info(shot.name, JSON.stringify(result))

      // Something of the protection survives in every crop…
      expect(result.patternCoverage).toBeGreaterThan(0.01)
      // …but it stays light: text reads against its darkest ink at least as
      // well as WCAG asks of body text (4.5 : 1), and the text does not fade.
      expect(result.textContrast).toBeGreaterThan(4.5)
      expect(result.darkestInk).toBeGreaterThan(150)
      expect(result.textInk).toBeLessThan(110)
    }, 60_000)
  }

  // The QR sits in the top margin, so only photos that include the top edge see it.
  for (const shot of PHOTOS.filter((photo) => photo.crop[1] === 0)) {
    it(`${shot.name}: the QR modules read as encoded`, async () => {
      const { image, map } = await photograph(guarded, shot)
      const { errorRate, pxPerModule } = qrModuleErrors(image, map, makeTemplate('klasicka').config.page)
      console.info(shot.name, 'QR', JSON.stringify({ errorRate, pxPerModule }))
      // Error correction level M restores up to ~15 % of the code. This
      // sampler is cruder than a phone's reader (one pixel per module, one
      // threshold for the whole code), so 8 % leaves the reader a margin and
      // still catches a decoration across the code (that measured 15 %).
      // Below three pixels a module a phone would not resolve it either, so
      // those photos are reported, not judged.
      expect(errorRate).toBeLessThan(pxPerModule >= 3 ? 0.08 : 1)
    }, 60_000)
  }
})

describe('QR across the built-in templates', () => {
  for (const builtIn of BUILT_IN_TEMPLATES) {
    it(`${builtIn.slug}: the QR fits the top margin or is left out`, async () => {
      const page = builtIn.config.page
      const size = qrSize(mm(page.marginTopMm))
      const modules = qrModules(PROTECTION.verifyUrl)!.length
      const sizeMm = (size / 72) * 25.4
      console.info(
        builtIn.slug,
        JSON.stringify({ marginTopMm: page.marginTopMm, qrMm: +sizeMm.toFixed(1), moduleMm: +(sizeMm / modules).toFixed(2) }),
      )
      const worksheet = builtIn.config.kind === 'pracovni_list'
      const props: RenderableTest = {
        ...testProps(),
        test: makeTest(worksheet ? { kind: 'pracovni_list' } : { variants: 1 }),
        template: makeTemplate(builtIn.slug),
        items: worksheet ? makeWorksheetItems() : makeItems(),
        protection: PROTECTION,
      }
      const { canvas } = await rasterize(await renderPdf(props))
      save(`sablona-${builtIn.slug}`, canvas)

      // Every built-in template has room for it today; a template without
      // room would draw no QR (`qrSize` 0) and keep the other layers.
      expect(size).toBeGreaterThan(0)
      // On the printed page itself every module is exactly as encoded —
      // nothing of the pattern or the watermark gets into the code.
      expect(qrModuleErrors(canvas, onPaper, page).errorRate).toBe(0)
    }, 60_000)
  }
})
