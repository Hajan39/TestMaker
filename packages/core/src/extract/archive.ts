import JSZip from 'jszip'
import { t } from '../i18n'
import { ExtractionError } from './types'

/** A part of a document longer than this when unpacked is not a teaching material but a trap (or damage). */
const MAX_PART_CHARS = 60_000_000

/** Opens an office file (they are all ZIP archives); a damaged one is reported in Czech. */
export async function openArchive(data: ArrayBuffer | Uint8Array): Promise<JSZip> {
  try {
    return await JSZip.loadAsync(data)
  } catch (cause) {
    throw new ExtractionError(t('core:extract.corrupted'), { cause })
  }
}

interface TextStream {
  on(event: 'data', handler: (chunk: string) => void): TextStream
  on(event: 'error', handler: (error: Error) => void): TextStream
  on(event: 'end', handler: () => void): TextStream
  resume(): TextStream
  pause(): TextStream
}

/**
 * Text of one part of the archive. Unpacked piece by piece, so a small file
 * that blows up when unpacked stops at the limit instead of filling memory.
 */
export function readPart(file: JSZip.JSZipObject, limit: number = MAX_PART_CHARS): Promise<string> {
  // `internalStream` is JSZip's documented API that its types leave out.
  const stream = (file as unknown as { internalStream(type: 'string'): TextStream }).internalStream('string')
  return new Promise((resolve, reject) => {
    const parts: string[] = []
    let length = 0
    stream
      .on('data', (chunk) => {
        length += chunk.length
        if (length > limit) {
          stream.pause()
          reject(new ExtractionError(t('core:extract.tooLarge')))
        } else parts.push(chunk)
      })
      .on('error', (cause) => reject(new ExtractionError(t('core:extract.corrupted'), { cause })))
      .on('end', () => resolve(parts.join('')))
      .resume()
  })
}

/** Reads an XML part; `null` when the archive has none. */
export async function readXml(zip: JSZip, path: string): Promise<Document | null> {
  const file = zip.file(path)
  if (!file) return null
  const doc = new DOMParser().parseFromString(await readPart(file), 'application/xml')
  if (doc.querySelector('parsererror')) throw new ExtractionError(t('core:extract.unreadablePart', { part: path.split('/').at(-1)! }))
  return doc
}
