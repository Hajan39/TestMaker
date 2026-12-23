import JSZip from 'jszip'
import { fileExtension } from './paths'

/** Image formats a browser can show; Word's vector EMF/WMF is not among them. */
const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  bmp: 'image/bmp',
  webp: 'image/webp',
  svg: 'image/svg+xml',
}

/** Smaller files are bullets and icons, not pictures for a question. */
const MIN_BYTES = 2_000
/** A long presentation can hold hundreds of pictures; nobody scrolls through them. */
const MAX_IMAGES = 60

/**
 * Pictures inside a Word, PowerPoint or OpenDocument file, in the order the
 * file numbers them. The file is only read in the browser.
 */
export async function extractImages(data: ArrayBuffer | Uint8Array): Promise<Blob[]> {
  const zip = await JSZip.loadAsync(data)
  const entries = Object.values(zip.files)
    .filter((file) => !file.dir && /(^|\/)(media|Pictures)\/[^/]+$/.test(file.name) && MIME[fileExtension(file.name)])
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))
  const images: Blob[] = []
  for (const file of entries) {
    if (images.length === MAX_IMAGES) break
    const bytes = await file.async('arraybuffer')
    if (bytes.byteLength >= MIN_BYTES) images.push(new Blob([bytes], { type: MIME[fileExtension(file.name)] }))
  }
  return images
}
