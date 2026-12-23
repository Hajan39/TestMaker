'use client'

import { extractImages, fileExtension, openPdfPages } from '@testmaker/core/extract'
import { t } from '@testmaker/core/i18n'
import { ASSET_MAX_BYTES, ASSET_MAX_SIDE, assetUrl } from './assetRules'
import { decode } from './imageText'
import { requestJson } from './requestJson'

/** Everything the browser does with an image before it becomes part of a question. */

export interface StoredImage {
  assetId: string
  /** Width divided by height. */
  ratio: number
}

/** A rectangle in fractions of the image size. */
export interface CropArea {
  x: number
  y: number
  width: number
  height: number
}

/** A picture to choose from; `draw` gives its pixels only when they are needed. */
export interface PictureSource {
  draw(): Promise<HTMLCanvasElement>
}

const DOCUMENTS = ['docx', 'pptx', 'odt', 'odp']

/** What the file dialog offers. */
export const PICTURE_ACCEPT = ['image/*', '.heic', '.heif', '.pdf', ...DOCUMENTS.map((ext) => `.${ext}`)].join(',')

/** Longest list of pages drawn from one PDF; a whole textbook would fill the memory. */
const MAX_PDF_PAGES = 40

/** Pictures in a file: the image itself, the pictures of a document, or the pages of a PDF. */
export async function openPictures(file: File): Promise<{ pictures: PictureSource[]; truncated: boolean; close(): void }> {
  const extension = fileExtension(file.name)
  if (extension === 'pdf' || file.type === 'application/pdf') {
    const pdf = await openPdfPages(await file.arrayBuffer())
    return {
      pictures: Array.from({ length: Math.min(pdf.count, MAX_PDF_PAGES) }, (_, i) => ({
        draw: () => pdf.render(i + 1, ASSET_MAX_SIDE * 1.5),
      })),
      truncated: pdf.count > MAX_PDF_PAGES,
      close: () => void pdf.close(),
    }
  }
  if (DOCUMENTS.includes(extension)) {
    const images = await extractImages(await file.arrayBuffer())
    if (images.length === 0) throw new Error(t('library:image.noneInDocument'))
    return { pictures: images.map((blob) => ({ draw: () => toCanvas(blob) })), truncated: false, close: () => {} }
  }
  return { pictures: [{ draw: () => toCanvas(file) }], truncated: false, close: () => {} }
}

async function toCanvas(blob: Blob): Promise<HTMLCanvasElement> {
  if (blob.type === 'image/svg+xml') {
    const url = URL.createObjectURL(blob)
    try {
      return await drawImage(await loadImage(url), ASSET_MAX_SIDE)
    } finally {
      URL.revokeObjectURL(url)
    }
  }
  const bitmap = await decode(blob instanceof File ? blob : new File([blob], '', { type: blob.type }))
  try {
    return drawImage(bitmap)
  } finally {
    bitmap.close()
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error(t('library:image.unreadable')))
    image.src = url
  })
}

/**
 * Draws an image (or a part of it) on white: a transparent picture would be
 * black in a JPEG. `side` stretches a vector or a small image to that size.
 */
function drawImage(
  source: HTMLImageElement | ImageBitmap | HTMLCanvasElement,
  side?: number,
  crop: CropArea = { x: 0, y: 0, width: 1, height: 1 },
): HTMLCanvasElement {
  const width = ('naturalWidth' in source ? source.naturalWidth : source.width) || 300
  const height = ('naturalHeight' in source ? source.naturalHeight : source.height) || 300
  const cut = { x: crop.x * width, y: crop.y * height, width: crop.width * width, height: crop.height * height }
  const longest = Math.max(cut.width, cut.height)
  // A photo straight from a phone would not fit a canvas in memory several times over.
  const scale = side ? side / longest : Math.min(1, (ASSET_MAX_SIDE * 2) / longest)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(cut.width * scale))
  canvas.height = Math.max(1, Math.round(cut.height * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error(t('library:image.unreadable'))
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.imageSmoothingQuality = 'high'
  context.drawImage(source, cut.x, cut.y, cut.width, cut.height, 0, 0, canvas.width, canvas.height)
  return canvas
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> =>
  new Promise((resolve) => canvas.toBlob(resolve, type, quality))

/** Cuts, shrinks and stores an image. Drawings stay PNG (sharp lines), photos become JPEG. */
export async function storeImage(source: HTMLCanvasElement, crop?: CropArea): Promise<StoredImage> {
  const cut = crop ?? { x: 0, y: 0, width: 1, height: 1 }
  const longest = Math.max(source.width * cut.width, source.height * cut.height)
  const canvas = drawImage(source, Math.min(ASSET_MAX_SIDE, longest), cut)
  let blob = await toBlob(canvas, 'image/png')
  // A PNG far below the limit is a drawing; a photo as PNG would be needlessly big.
  if (!blob || blob.size > ASSET_MAX_BYTES / 3) blob = await toBlob(canvas, 'image/jpeg', 0.88)
  if (blob && blob.size > ASSET_MAX_BYTES) blob = await toBlob(canvas, 'image/jpeg', 0.6)
  if (!blob) throw new Error(t('library:image.unreadable'))
  const { id } = await requestJson<{ id: string }>(
    '/api/assets',
    { method: 'POST', headers: { 'content-type': blob.type }, body: blob },
    t('library:image.saveFailed'),
  )
  if (!id) throw new Error(t('library:image.saveFailed'))
  return { assetId: id, ratio: canvas.width / canvas.height }
}

/** Diameter of a number on paper, in points. */
const MARK_SIZE = 15
/** Width of the text column on A4 in points, roughly — good enough for the size of a number. */
const COLUMN_WIDTH = 500

/**
 * Draws the numbers into the image and stores the result as another image.
 * With the numbers inside, PDF, Word and the preview print the same thing.
 */
export async function storeNumberedImage(
  sourceAssetId: string,
  spots: { x: number; y: number }[],
  widthPercent: number,
): Promise<StoredImage> {
  const image = await loadImage(assetUrl(sourceAssetId))
  // A small picture is enlarged first, otherwise its numbers would be blurred.
  const canvas = drawImage(image, ASSET_MAX_SIDE)
  const context = canvas.getContext('2d')!
  const size = Math.min(canvas.width, canvas.height) / 8
  const diameter = Math.min(size, (MARK_SIZE / ((COLUMN_WIDTH * widthPercent) / 100)) * canvas.width)
  context.lineWidth = diameter / 14
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.font = `bold ${diameter * 0.62}px sans-serif`
  spots.forEach((spot, i) => {
    // The whole circle stays inside even when the spot is at the very edge.
    const inside = (value: number, length: number) =>
      Math.min(length - diameter * 0.55, Math.max(diameter * 0.55, value * length))
    const x = inside(spot.x, canvas.width)
    const y = inside(spot.y, canvas.height)
    context.beginPath()
    context.arc(x, y, diameter / 2, 0, 2 * Math.PI)
    context.fillStyle = '#ffffff'
    context.fill()
    context.strokeStyle = '#111111'
    context.stroke()
    context.fillStyle = '#111111'
    context.fillText(String(i + 1), x, y + diameter * 0.04)
  })
  return storeImage(canvas)
}
