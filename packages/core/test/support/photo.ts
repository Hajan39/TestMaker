/// <reference path="../../src/extract/pdfjs-worker.d.ts" />
/**
 * Simulated photos of printed papers, for checking the PDF protection layers
 * the way a phone camera sees them (`test/protection-images.test.ts`,
 * `scripts/ocr-protection.ts`). Papers are rasterized at print resolution
 * with pdf.js and "photographed": crop, keystone perspective, tilt, dim
 * uneven light, sensor noise and JPEG compression — all seeded, so a photo is
 * the same on every run.
 */
import '../../src/extract/uint8array-polyfill'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { createElement } from 'react'
import { renderToBuffer } from '@react-pdf/renderer'
import { TestDocument } from '../../src/pdf/TestDocument'
import { registerServerFonts } from '../../src/pdf/node'
import { qrModules, qrSize, type PdfProtection } from '../../src/pdf/protection'
import { mm } from '../../src/pdf/styles'
import type { RenderableTest } from '../../src/schema/test'
import { makeItems, makeTemplate, makeTest } from '../fixtures'

registerServerFonts()

/** Print resolution the paper is rasterized at before it is photographed. */
export const PRINT_DPI = 300
const SCALE = PRINT_DPI / 72
const A4_WIDTH = 595.28

/** A realistic notice address — its length decides the QR version. */
export const PROTECTION: PdfProtection = {
  editionId: 'TM-7K4P-29WX',
  schoolName: 'ZŠ Ukázková',
  verifyUrl: 'https://testmaker.skola-ukazkova.cz/vydani/TM-7K4P-29WX',
}

export const testProps = (): RenderableTest => ({
  test: makeTest({ variants: 1 }),
  template: makeTemplate('klasicka'),
  items: makeItems(),
  variant: 'A',
  withKey: false,
  assets: {},
})

// -- canvas (the one pdf.js itself depends on) --------------------------------

interface Ctx {
  fillStyle: unknown
  globalCompositeOperation: string
  fillRect(x: number, y: number, w: number, h: number): void
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void
  resetTransform(): void
  drawImage(image: unknown, ...args: number[]): void
  getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray }
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): { addColorStop(o: number, c: string): void }
}
export interface Canvas {
  width: number
  height: number
  getContext(kind: '2d'): Ctx
  toBuffer(mime: 'image/png'): Buffer
  encode(format: 'jpeg', quality: number): Promise<Buffer>
}
interface CanvasModule {
  createCanvas(width: number, height: number): Canvas
  loadImage(source: Buffer): Promise<{ width: number; height: number }>
}

let loaded: Promise<{ canvas: CanvasModule; pdfjs: typeof import('pdfjs-dist/legacy/build/pdf.mjs') }> | null = null
function libraries() {
  loaded ??= (async () => {
    const require = createRequire(import.meta.url)
    const pdfRequire = createRequire(require.resolve('pdfjs-dist/package.json'))
    const canvas = (await import(pathToFileURL(pdfRequire.resolve('@napi-rs/canvas')).href)) as CanvasModule
    const [pdfjs, worker] = await Promise.all([
      import('pdfjs-dist/legacy/build/pdf.mjs'),
      import('pdfjs-dist/legacy/build/pdf.worker.mjs'),
    ])
    ;(globalThis as { pdfjsWorker?: unknown }).pdfjsWorker ??= worker
    return { canvas, pdfjs }
  })()
  return loaded
}

export async function renderPdf(props: RenderableTest): Promise<Uint8Array> {
  return new Uint8Array(await renderToBuffer(createElement(TestDocument, props) as never))
}

export interface PaperText {
  str: string
  /** Points from the top-left corner. */
  x: number
  y: number
}

/** First page at print resolution, plus its text with positions. */
export async function rasterize(pdf: Uint8Array): Promise<{ canvas: Canvas; text: PaperText[] }> {
  const { canvas: lib, pdfjs } = await libraries()
  const task = pdfjs.getDocument({ data: pdf.slice() })
  const doc = await task.promise
  try {
    const page = await doc.getPage(1)
    const viewport = page.getViewport({ scale: SCALE })
    const canvas = lib.createCanvas(Math.round(viewport.width), Math.round(viewport.height))
    await page.render({ canvas: canvas as never, viewport }).promise
    const content = await page.getTextContent()
    const text = content.items
      .filter((item): item is typeof item & { str: string; transform: number[] } => 'str' in item)
      .map((item) => ({ str: item.str, x: item.transform[4]!, y: viewport.height / SCALE - item.transform[5]! }))
    return { canvas, text }
  } finally {
    await task.destroy()
  }
}

// -- photos -------------------------------------------------------------------

export type Point = [number, number]
export interface Photo {
  name: string
  /** Region of the paper in points (x, y from the top-left, width, height). */
  crop: [number, number, number, number]
  /** Photo width in pixels — how much detail the camera resolves. */
  width: number
  rotateDeg?: number
  /** Top edge narrower than the bottom by this fraction (camera tilted back). */
  keystone?: number
  /** Dim uneven light: the darkest corner multiplies the paper by this. */
  light?: number
  /** JPEG quality, 0–100. */
  jpeg?: number
}

/** A4 is 595 × 842 points; crops are in points from the top-left corner. */
export const PHOTOS: Photo[] = [
  { name: 'cela-stranka', crop: [0, 0, 595, 842], width: 3000, light: 0.82, jpeg: 85 },
  { name: 'cela-stranka-nizke-rozliseni', crop: [0, 0, 595, 842], width: 1200, jpeg: 75 },
  { name: 'otazka', crop: [40, 150, 515, 70], width: 2000, jpeg: 85 },
  { name: 'otazka-s-odpovedmi', crop: [40, 150, 515, 170], width: 2000, light: 0.85, jpeg: 80 },
  { name: 'detail-textu', crop: [50, 165, 200, 30], width: 1200, jpeg: 85 },
  { name: 'natocena', crop: [0, 0, 595, 420], width: 2400, rotateDeg: 4, jpeg: 85 },
  { name: 'perspektiva', crop: [0, 0, 595, 842], width: 2400, keystone: 0.12, rotateDeg: -2, jpeg: 85 },
  { name: 'horsi-svetlo-komprese', crop: [0, 0, 595, 600], width: 1800, light: 0.6, jpeg: 45 },
]

function seededNoise(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 2 ** 32
  }
}

/** Photographs the paper; returns the photo and where a paper point (in points) lands in it. */
export async function photograph(paper: Canvas, shot: Photo): Promise<{ image: Canvas; map: (p: Point) => Point }> {
  const { canvas: lib } = await libraries()
  const [cx, cy, cw, ch] = shot.crop.map((v) => v * SCALE) as [number, number, number, number]
  const scale = shot.width / cw
  const width = Math.round(cw * scale)
  const height = Math.round(ch * scale)
  const keystone = shot.keystone ?? 0
  const rowFactor = (y: number) => 1 - keystone * (1 - y / height)

  // Keystone, row by row: the top of the frame is squeezed towards the centre.
  const squeezed = lib.createCanvas(width, height)
  const sctx = squeezed.getContext('2d')
  sctx.fillStyle = '#ffffff'
  sctx.fillRect(0, 0, width, height)
  for (let y = 0; y < height; y += 1) {
    const k = rowFactor(y)
    sctx.drawImage(paper, cx, cy + y / scale, cw, 1 / scale, (width * (1 - k)) / 2, y, width * k, 1)
  }

  // Tilt around the centre.
  const angle = ((shot.rotateDeg ?? 0) * Math.PI) / 180
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const e = width / 2 - cos * (width / 2) + sin * (height / 2)
  const f = height / 2 - sin * (width / 2) - cos * (height / 2)
  const image = lib.createCanvas(width, height)
  const ctx = image.getContext('2d')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)
  ctx.setTransform(cos, sin, -sin, cos, e, f)
  ctx.drawImage(squeezed, 0, 0)
  ctx.resetTransform()

  // Dim, uneven light and sensor noise.
  if (shot.light) {
    const level = Math.round(255 * shot.light)
    const gradient = ctx.createLinearGradient(0, 0, width, height)
    gradient.addColorStop(0, '#ffffff')
    gradient.addColorStop(1, `rgb(${level},${level},${level})`)
    ctx.globalCompositeOperation = 'multiply'
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, width, height)
    ctx.globalCompositeOperation = 'source-over'
    const random = seededNoise(width * 31 + height)
    for (let i = 0; i < (width * height) / 40; i += 1) {
      const shade = Math.round(120 + random() * 100)
      ctx.fillStyle = `rgba(${shade},${shade},${shade},0.25)`
      ctx.fillRect(Math.floor(random() * width), Math.floor(random() * height), 1, 1)
    }
  }

  let result = image
  if (shot.jpeg) {
    const decoded = await lib.loadImage(await image.encode('jpeg', shot.jpeg))
    result = lib.createCanvas(width, height)
    result.getContext('2d').drawImage(decoded, 0, 0)
  }

  const map = ([px, py]: Point): Point => {
    const x0 = (px * SCALE - cx) * scale
    const y0 = (py * SCALE - cy) * scale
    const x1 = width / 2 + (x0 - width / 2) * rowFactor(y0)
    return [cos * x1 - sin * y0 + e, sin * x1 + cos * y0 + f]
  }
  return { image: result, map }
}

/** Bounding box in the photo of the QR with its quiet zone, for `measure`'s `skip`. */
export function qrBox(map: (p: Point) => Point, page: { marginTopMm: number; marginRightMm: number }) {
  const size = qrSize(mm(page.marginTopMm))
  const right = A4_WIDTH - mm(page.marginRightMm) + 6
  const left = right - size - 12
  const corners = [map([left, 0]), map([right, 0]), map([left, mm(page.marginTopMm)]), map([right, mm(page.marginTopMm)])]
  const xs = corners.map((c) => c[0])
  const ys = corners.map((c) => c[1])
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as [number, number, number, number]
}

/** The paper at print resolution as-is: a point maps straight to its pixel. */
export const onPaper = ([x, y]: Point): Point => [x * SCALE, y * SCALE]

// -- measurements -------------------------------------------------------------

function luminance(image: Canvas): Float32Array {
  const { data } = image.getContext('2d').getImageData(0, 0, image.width, image.height)
  const out = new Float32Array(image.width * image.height)
  for (let i = 0; i < out.length; i += 1) out[i] = 0.2126 * data[i * 4]! + 0.7152 * data[i * 4 + 1]! + 0.0722 * data[i * 4 + 2]!
  return out
}

/** WCAG contrast ratio of two grey levels (0–255). */
export function contrast(a: number, b: number): number {
  const linear = (v: number) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  const [l1, l2] = [linear(a), linear(b)].sort((x, y) => y - x) as [number, number]
  return (l1 + 0.05) / (l2 + 0.05)
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 255
  const sorted = [...values].sort((x, y) => x - y)
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length * p) / 100))]!
}

/**
 * Pattern visibility and text contrast from the same photo of the plain and
 * the protected paper: where the plain one is blank paper and the protected
 * one darker, that is protection ink; where the plain one is dark, text.
 * `skip` leaves out a box of the photo (the QR: it is in the margin, never
 * behind text, and dark by design).
 */
export function measure(plain: Canvas, guarded: Canvas, skip?: [number, number, number, number]) {
  const a = luminance(plain)
  const b = luminance(guarded)
  let paper = 0
  const ink: number[] = []
  const text: number[] = []
  for (let i = 0; i < a.length; i += 1) {
    const x = i % plain.width
    const y = Math.floor(i / plain.width)
    if (skip && x >= skip[0] && x <= skip[2] && y >= skip[1] && y <= skip[3]) continue
    if (a[i]! < 90) text.push(b[i]!)
    else if (a[i]! > 225) {
      paper += 1
      if (a[i]! - b[i]! > 8) ink.push(b[i]!)
    }
  }
  const darkestInk = percentile(ink, 2)
  const textInk = percentile(text, 50)
  return {
    /** Share of blank paper that carries visible protection ink. */
    patternCoverage: +(ink.length / Math.max(1, paper)).toFixed(4),
    darkestInk: Math.round(darkestInk),
    textInk: Math.round(textInk),
    /** Text against the darkest protection ink behind it. */
    textContrast: +contrast(textInk, darkestInk).toFixed(2),
  }
}

/**
 * Reads each QR module at its centre in the photo and compares it with what
 * was encoded: the share read wrongly, and how many photo pixels one module spans.
 */
export function qrModuleErrors(image: Canvas, map: (p: Point) => Point, page: { marginTopMm: number; marginRightMm: number }) {
  const modules = qrModules(PROTECTION.verifyUrl)!
  const n = modules.length
  const size = qrSize(mm(page.marginTopMm))
  const left = A4_WIDTH - mm(page.marginRightMm) - size
  const top = (mm(page.marginTopMm) - size) / 2
  const lum = luminance(image)
  const sample = ([x, y]: Point) => lum[Math.round(y) * image.width + Math.round(x)] ?? 255
  const values = modules.flatMap((row, r) =>
    row.map((dark, c) => ({ dark, value: sample(map([left + ((c + 0.5) * size) / n, top + ((r + 0.5) * size) / n])) })),
  )
  const levels = values.map((v) => v.value)
  const threshold = (Math.min(...levels) + Math.max(...levels)) / 2
  const wrong = values.filter((v) => v.value < threshold !== v.dark).length
  const corner = map([left, top])
  const far = map([left + size, top])
  return {
    errorRate: +(wrong / values.length).toFixed(4),
    pxPerModule: +(Math.hypot(far[0] - corner[0], far[1] - corner[1]) / n).toFixed(2),
  }
}
