/// <reference path="./pdfjs-worker.d.ts" />
import './uint8array-polyfill'
import { normalizeText, type ExtractionResult } from './types'

/**
 * PDF via pdf.js. The import is dynamic so the package can also be loaded on
 * the server, where extraction is not used.
 *
 * pdf.js's own worker is not started: extraction already runs in a web
 * worker, where pdf.js has no `window` or `workerSrc` and fails with "No
 * GlobalWorkerOptions.workerSrc specified". The worker module is therefore
 * loaded here and pdf.js uses it on the same thread.
 */
async function loadPdfjs() {
  // The legacy build: the standard one needs `Map.getOrInsertComputed` and
  // other APIs only the newest browsers have, so older iPads failed to read PDFs.
  const [pdfjs, pdfjsWorker] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.mjs'),
  ])
  const global = globalThis as { pdfjsWorker?: unknown }
  global.pdfjsWorker ??= pdfjsWorker
  return pdfjs
}

export async function extractPdf(data: ArrayBuffer | Uint8Array): Promise<ExtractionResult> {
  const pdfjs = await loadPdfjs()
  const doc = await pdfjs.getDocument({ data, useSystemFonts: true }).promise

  const numPages = doc.numPages
  const pages: string[] = []
  try {
    for (let i = 1; i <= numPages; i += 1) {
      const page = await doc.getPage(i)
      const content = await page.getTextContent()
      const line: string[] = []
      let lastY: number | null = null
      for (const item of content.items) {
        if (!('str' in item)) continue
        const y = item.transform[5] as number
        if (lastY !== null && Math.abs(y - lastY) > 2) line.push('\n')
        line.push(item.str)
        if (item.hasEOL) line.push('\n')
        lastY = y
      }
      pages.push(line.join(''))
      page.cleanup()
    }
  } finally {
    await doc.cleanup()
  }

  const text = normalizeText(pages.join('\n\n'))
  const perPage = numPages > 0 ? text.length / numPages : 0
  return { text, pageCount: numPages, needsOcr: perPage < 50 }
}

/** An open PDF whose pages can be drawn one by one — for picking an image out of it. */
export interface PdfPages {
  count: number
  /** Draws a page (from 1) into a new canvas whose longer side is `maxSide` pixels. */
  render(page: number, maxSide: number): Promise<HTMLCanvasElement>
  close(): Promise<void>
}

export async function openPdfPages(data: ArrayBuffer | Uint8Array): Promise<PdfPages> {
  const pdfjs = await loadPdfjs()
  const task = pdfjs.getDocument({ data })
  const doc = await task.promise
  return {
    count: doc.numPages,
    async render(number, maxSide) {
      const page = await doc.getPage(number)
      const size = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: maxSide / Math.max(size.width, size.height) })
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(viewport.width)
      canvas.height = Math.round(viewport.height)
      await page.render({ canvas, viewport }).promise
      return canvas
    },
    close: () => task.destroy(),
  }
}

/**
 * Draws the first page of a PDF into a canvas `cssWidth` CSS pixels wide —
 * sharp on high-density screens. Used for previews: a PDF in an iframe shows
 * nothing in Chrome on Android, and a canvas looks the same everywhere.
 */
export async function renderPdfFirstPage(
  data: ArrayBuffer | Uint8Array,
  canvas: HTMLCanvasElement,
  cssWidth: number,
): Promise<void> {
  const pdfjs = await loadPdfjs()
  const task = pdfjs.getDocument({ data })
  const doc = await task.promise
  try {
    const page = await doc.getPage(1)
    const scale = (cssWidth * (globalThis.devicePixelRatio || 1)) / page.getViewport({ scale: 1 }).width
    const viewport = page.getViewport({ scale })
    canvas.width = Math.round(viewport.width)
    canvas.height = Math.round(viewport.height)
    await page.render({ canvas, viewport }).promise
  } finally {
    await task.destroy()
  }
}
