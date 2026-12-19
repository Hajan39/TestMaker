/**
 * OCR on simulated photos of a protected and a plain test — a repeatable check
 * that the protection layers do not get in the way of reading the paper, and
 * whether the edition id survives in a photo. Not part of `pnpm test`:
 * Tesseract downloads its Czech language data on the first run.
 *
 *     pnpm --filter @testmaker/web exec tsx ../../packages/core/scripts/ocr-protection.ts
 *
 * Prints per photo the share of the paper's own words read back, and the
 * character accuracy (1 − edit distance / length, which also counts the
 * watermark text the OCR reads on top as errors) and saves the photos and OCR output to
 * `packages/core/test/tmp/ochrana/ocr/`. Exit code 1 when the protected paper
 * reads clearly worse than the plain one, or the footer id is not recognised.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { PHOTOS, PROTECTION, photograph, rasterize, renderPdf, testProps, type PaperText, type Photo } from '../test/support/photo'

const OUT = resolve(import.meta.dirname, '..', 'test', 'tmp', 'ochrana', 'ocr')
mkdirSync(resolve(OUT, 'tessdata'), { recursive: true })

type Worker = { recognize(image: Buffer): Promise<{ data: { text: string } }>; terminate(): Promise<unknown> }
// tesseract.js is the app's dependency (photo transcription in the browser).
const appRequire = createRequire(resolve(import.meta.dirname, '../../../apps/web/package.json'))
const { createWorker } = (await import(pathToFileURL(appRequire.resolve('tesseract.js')).href)) as {
  createWorker(lang: string, oem?: number, options?: { cachePath?: string }): Promise<Worker>
}

const normalize = (text: string) => text.normalize('NFC').replace(/\s+/g, ' ').trim()

/** Character accuracy against the expected text: 1 − edit distance / length. */
function accuracy(got: string, want: string): number {
  const a = normalize(got)
  const b = normalize(want)
  const row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i += 1) {
    let previous = row[0]!
    row[0] = i
    for (let j = 1; j <= b.length; j += 1) {
      const kept = row[j]!
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1))
      previous = kept
    }
  }
  return Math.max(0, 1 - row[b.length]! / Math.max(1, b.length))
}

/**
 * Share of the paper's own words found in the OCR output. Unlike the edit
 * distance it does not count the watermark or microtext the OCR reads on top
 * as errors — the question is whether the content still reads.
 */
function wordRecall(got: string, want: string): number {
  const words = (text: string) => normalize(text).toLowerCase().split(' ').filter((word) => word.length > 2)
  const pool = new Map<string, number>()
  for (const word of words(got)) pool.set(word, (pool.get(word) ?? 0) + 1)
  const expected = words(want)
  let found = 0
  for (const word of expected) {
    const left = pool.get(word) ?? 0
    if (left > 0) {
      found += 1
      pool.set(word, left - 1)
    }
  }
  return found / Math.max(1, expected.length)
}

/** The paper's own text inside a crop — what a reader should get back. */
const textIn = (crop: Photo['crop'], items: PaperText[]) =>
  items
    .filter((item) => item.x >= crop[0] && item.x <= crop[0] + crop[2] && item.y >= crop[1] && item.y <= crop[1] + crop[3])
    .map((item) => item.str)
    .join(' ')

const worker = await createWorker('ces', 1, { cachePath: resolve(OUT, 'tessdata') })
const props = testProps()
const plain = await rasterize(await renderPdf(props))
const guarded = await rasterize(await renderPdf({ ...props, protection: PROTECTION }))

let failed = false
const rows: string[] = []
for (const shot of PHOTOS) {
  const want = textIn(shot.crop, plain.text)
  const a = await photograph(plain.canvas, shot)
  const b = await photograph(guarded.canvas, shot)
  const plainText = (await worker.recognize(a.image.toBuffer('image/png'))).data.text
  const guardedText = (await worker.recognize(b.image.toBuffer('image/png'))).data.text
  const result = {
    plain: accuracy(plainText, want),
    guarded: accuracy(guardedText, want),
    plainWords: wordRecall(plainText, want),
    guardedWords: wordRecall(guardedText, want),
  }
  writeFileSync(resolve(OUT, `${shot.name}-s-ochranou.png`), b.image.toBuffer('image/png'))
  writeFileSync(resolve(OUT, `${shot.name}.txt`), `== s ochranou ==\n${guardedText}\n== bez ochrany ==\n${plainText}`)
  // Judged by the words of the content: the protection text read on top is not a loss.
  const worse = result.guardedWords < result.plainWords - 0.05
  if (worse) failed = true
  const pct = (value: number) => `${(value * 100).toFixed(1).padStart(5)} %`
  rows.push(
    `${shot.name.padEnd(30)} slova obsahu: bez ochrany ${pct(result.plainWords)}, s ochranou ${pct(result.guardedWords)}` +
      `   | znaky: ${pct(result.plain)} / ${pct(result.guarded)}${worse ? '   ← horší' : ''}`,
  )
}

// The footer carries the edition id in plain text — the most legible copy of it.
const footer = await photograph(guarded.canvas, { name: 'paticka', crop: [0, 800, 595, 42], width: 2400, jpeg: 80 })
writeFileSync(resolve(OUT, 'paticka-s-ochranou.png'), footer.image.toBuffer('image/png'))
const footerText = (await worker.recognize(footer.image.toBuffer('image/png'))).data.text
const idFound = footerText.replace(/\s/g, '').includes(PROTECTION.editionId)
if (!idFound) failed = true
await worker.terminate()

console.log(rows.join('\n'))
console.log(`\nčíslo vydání v patičce: ${idFound ? 'přečteno' : 'NEPŘEČTENO'} (${normalize(footerText)})`)
process.exit(failed ? 1 : 0)
