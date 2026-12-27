import { t } from '../i18n'
import type { ExtractedMaterial } from '../schema/material'
import { extractDocx } from './docx'
import { extractHtml } from './html'
import { extractOdf } from './odf'
import { extractPptx } from './pptx'
import { extractPdf, openPdfPages, renderPdfFirstPage } from './pdf'
import { fileExtension, IMAGE_EXTENSIONS, parsePath, skipReason } from './paths'
import { ExtractionError, normalizeText, UnsupportedFileError, type ExtractionResult } from './types'

export * from './paths'
export * from './similarity'
export * from './grouping'
export * from './types'
export { extractDocx, extractHtml, extractOdf, extractPdf, extractPptx, openPdfPages, renderPdfFirstPage }
export type { PdfPages } from './pdf'
export { extractImages } from './images'

const MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  odp: 'application/vnd.oasis.opendocument.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  html: 'text/html',
  htm: 'text/html',
  txt: 'text/plain',
  md: 'text/markdown',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
  gif: 'image/gif',
  bmp: 'image/bmp',
}

/** Is it a photo whose text is read in the browser by the model or OCR, not by `extractFile`? */
export function isImageFile(fileName: string): boolean {
  return (IMAGE_EXTENSIONS as readonly string[]).includes(fileExtension(fileName))
}

/** Formats read via `DOMParser`. */
const DOM_EXTENSIONS = new Set(['odp', 'odt', 'ods', 'docx', 'pptx', 'html', 'htm'])

/**
 * Does reading the file need `DOMParser`? A web worker has none, so such
 * files must be read on the page's main thread.
 */
export function needsDom(fileName: string): boolean {
  return DOM_EXTENSIONS.has(fileExtension(fileName))
}

/** How a file of the type starts; the name alone says nothing about what is inside. */
const SIGNATURES: Record<string, string> = { pdf: '%PDF', odp: 'PK', odt: 'PK', ods: 'PK', docx: 'PK', pptx: 'PK' }

/** Refuses a file whose content is something else than its name says. */
async function checkContent(file: File, ext: string): Promise<void> {
  const signature = SIGNATURES[ext]
  const isText = ['html', 'htm', 'txt', 'md'].includes(ext)
  if (!signature && !isText) return
  // Some programs put a few bytes before the PDF header; readers accept it within the first kilobyte.
  const start = String.fromCharCode(...new Uint8Array(await file.slice(0, 1024).arrayBuffer()))
  const matches = isText ? !start.includes('\0') : ext === 'pdf' ? start.includes(signature!) : start.startsWith(signature!)
  if (!matches) throw new ExtractionError(t('core:extract.otherContent', { extension: ext.toUpperCase() }))
}

/** Extracts text according to the file extension. */
export async function extractFile(file: File): Promise<ExtractionResult> {
  const ext = fileExtension(file.name)
  await checkContent(file, ext)
  switch (ext) {
    case 'pdf':
      return extractPdf(await file.arrayBuffer())
    case 'odp':
    case 'odt':
    case 'ods':
      return extractOdf(await file.arrayBuffer())
    case 'docx':
      return extractDocx(await file.arrayBuffer())
    case 'pptx':
      return extractPptx(await file.arrayBuffer())
    case 'html':
    case 'htm':
      return extractHtml(await file.text())
    case 'txt':
    case 'md': {
      const text = normalizeText(await file.text())
      // `needsOcr` marks a scan without a text layer — TXT/MD is always a text
      // format, a short text here means an empty file, not a scanned image.
      return { text, pageCount: null, needsOcr: false }
    }
    case 'png':
    case 'jpg':
    case 'jpeg':
    case 'webp':
    case 'heic':
    case 'heif':
    case 'gif':
    case 'bmp':
      // Photos are read in the browser (model, or OCR as a fallback), not here.
      throw new UnsupportedFileError(file.name, t('core:extract.hints.image'))
    case 'doc':
    case 'ppt':
    case 'xls':
      throw new UnsupportedFileError(file.name, t('core:extract.hints.legacyFormat'))
    default:
      throw new UnsupportedFileError(file.name, t('core:extract.hints.unknownExtension'))
  }
}

/** SHA-256 of the text as hex — prevents importing the same content twice. */
export async function hashText(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

export interface ProcessedFile {
  status: 'ok' | 'skipped' | 'error'
  relativePath: string
  material?: ExtractedMaterial
  reason?: string
}

/** Our own messages pass through; what a library says is English and technical. */
function failureReason(error: unknown): string {
  if (error instanceof ExtractionError) return error.message
  console.error('Extraction failed:', error)
  const locked = error instanceof Error && error.name === 'PasswordException'
  return locked ? t('core:extract.locked') : t('core:extract.corrupted')
}

/** Processes one file from the folder selection into a material ready to be sent. */
export async function processFile(file: File, relativePathOverride?: string): Promise<ProcessedFile> {
  const relativePath =
    relativePathOverride ??
    ((file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name)

  const skip = skipReason(relativePath)
  if (skip) return { status: 'skipped', relativePath, reason: skip }

  try {
    return await processedFromText(file, relativePath, await extractFile(file))
  } catch (error) {
    return {
      status: 'error',
      relativePath,
      reason: failureReason(error),
    }
  }
}

/**
 * Material from already extracted text. Used by `processFile` and by the
 * browser for photos, whose text comes from the model or OCR.
 */
export async function processedFromText(
  file: File,
  relativePath: string,
  result: ExtractionResult,
): Promise<ProcessedFile> {
  if (result.text.length < 40 && !result.needsOcr) {
    // The reason is a code the web maps to a message (`skipLabel`), like `SkipReason`.
    return { status: 'skipped', relativePath, reason: 'prázdný text' }
  }
  const parsed = parsePath(relativePath)
  return {
    status: 'ok',
    relativePath,
    material: {
      relativePath,
      fileName: parsed.fileName,
      subject: parsed.subject,
      grade: parsed.grade,
      topic: parsed.topic,
      mimeType: MIME_BY_EXT[parsed.extension] ?? file.type ?? 'application/octet-stream',
      sizeBytes: file.size,
      text: result.text,
      pageCount: result.pageCount,
      needsOcr: result.needsOcr,
      contentHash: await hashText(result.text),
    },
  }
}
