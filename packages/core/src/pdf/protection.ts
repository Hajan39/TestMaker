import QRCode from 'qrcode'
import { t } from '../i18n'
import { PAGE_HEIGHT, PAGE_WIDTH } from './layout'
import { hashSeed, seededRandom } from './shuffle'

/**
 * Protection layers of a printed test: an edition id, a diagonal watermark,
 * a fine guilloché background, microtext and a QR code pointing to a public
 * notice page. They make a photographed question harder to pass off and let a
 * leaked copy be traced to the PDF it was printed from. They do not stop
 * anyone from photographing a test or from asking an AI tool about it.
 *
 * Everything here is pure — the edition id and URL come from the caller, so
 * the same edition always draws the same pattern.
 */
export interface PdfProtection {
  /** Opaque edition id, e.g. `TM-7K4P-29QX` — the same on every page of one PDF. */
  editionId: string
  /** School name for the watermark; empty prints without it. */
  schoolName: string
  /** Public notice page the QR leads to; `null` prints no QR. */
  verifyUrl: string | null
  /** One of several unique copies printed at once: its number and how many there are. */
  copy?: { number: number; total: number }
}

/** What the paper prints as its mark: the edition id, and the copy number for a unique copy. */
export function editionMark(protection: PdfProtection): string {
  return protection.copy
    ? `${protection.editionId}  ·  ${t('pdf:protection.copy', { number: protection.copy.number, total: protection.copy.total })}`
    : protection.editionId
}

/**
 * Most unique copies in one export: a large class. Each copy is its own PDF
 * pages (~100 kB a page), and the file must stay under the 4.5 MB response
 * limit on Vercel — the server checks the real size too.
 */
export const MAX_UNIQUE_COPIES = 35

/** How the variants go round the copies: all A, all B, or A, B, A, B… so neighbours differ. */
export type CopiesVariant = 'A' | 'B' | 'stridat'

/** Variant of copy `index` (0-based). */
export function copyVariant(mode: CopiesVariant, index: number): 'A' | 'B' {
  if (mode === 'stridat') return index % 2 === 0 ? 'A' : 'B'
  return mode
}

/**
 * No 0/O/Q, 1/I/L — an id read off a photo must not be ambiguous. Q went last:
 * OCR on a photographed footer read it as 0.
 */
const EDITION_ALPHABET = '23456789ABCDEFGHJKMNPRSTUVWXYZ'

/** Shape of an edition id (Q still accepted: ids issued before it was dropped); also guards the public notice route. */
export const EDITION_ID_PATTERN = /^TM-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/

/**
 * A new random edition id: 8 characters of a 30-letter alphabet (~39 bits).
 * The caller stores it under a unique key and draws again on a clash.
 */
export function newEditionId(random: (bytes: Uint8Array) => Uint8Array = (bytes) => crypto.getRandomValues(bytes)): string {
  const bytes = random(new Uint8Array(8))
  const chars = Array.from(bytes, (byte) => EDITION_ALPHABET[byte % EDITION_ALPHABET.length])
  return `TM-${chars.slice(0, 4).join('')}-${chars.slice(4).join('')}`
}

/** The watermark line: school · test · id · TestMaker, with empty parts left out. */
export function watermarkLine(protection: PdfProtection, title: string): string {
  return [protection.schoolName, title, protection.editionId, 'TestMaker']
    .map((part) => part.trim())
    .filter(Boolean)
    .join('  ·  ')
}

/** Microtext: short and repeated — id, mark, school abbreviation. */
export function microtextLine(protection: PdfProtection): string {
  const school = protection.schoolName.trim().slice(0, 24).toUpperCase()
  const unit = [protection.editionId, 'TESTMAKER', school].filter(Boolean).join(' ')
  return Array.from({ length: 12 }, () => unit).join('  ')
}

/**
 * Wavy guilloché lines across the whole page, as SVG path data. Two families
 * of sines with phases and wavelengths taken from the edition id cross each
 * other, so every edition gets its own pattern, stable across its pages.
 */
export function guillochePaths(editionId: string): string[] {
  const rand = seededRandom(hashSeed(editionId))
  const step = 6
  const paths: string[] = []
  for (const family of [0, 1]) {
    const wave1 = 70 + rand() * 60
    const wave2 = 23 + rand() * 17
    const amp1 = 5 + rand() * 4
    const amp2 = 1.5 + rand() * 2
    const phase = rand() * Math.PI * 2
    const spacing = 15 + rand() * 4
    for (let row = 0, y0 = -10 + family * (spacing / 2); y0 < PAGE_HEIGHT + 10; row += 1, y0 += spacing) {
      const shift = phase + row * 0.35 * (family === 0 ? 1 : -1)
      const points: string[] = []
      for (let x = 0; x <= PAGE_WIDTH + step; x += step) {
        const y =
          y0 +
          amp1 * Math.sin((2 * Math.PI * x) / wave1 + shift) +
          amp2 * Math.sin((2 * Math.PI * x) / wave2 - shift * 1.7)
        points.push(`${x.toFixed(1)} ${y.toFixed(1)}`)
      }
      paths.push(`M${points.join(' L')}`)
    }
  }
  return paths
}

/**
 * QR modules (`true` = dark) for the notice URL. A failure to encode must not
 * take the whole PDF down, so it answers `null` and the PDF prints without QR.
 */
export function qrModules(url: string | null): boolean[][] | null {
  if (!url) return null
  try {
    const { modules } = QRCode.create(url, { errorCorrectionLevel: 'M' })
    return Array.from({ length: modules.size }, (_, row) =>
      Array.from({ length: modules.size }, (_, col) => Boolean(modules.get(row, col))),
    )
  } catch {
    return null
  }
}

/** QR as one SVG path of unit squares, in module coordinates. */
export function qrPath(modules: boolean[][]): string {
  const parts: string[] = []
  modules.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (dark) parts.push(`M${x} ${y}h1v1h-1z`)
    }),
  )
  return parts.join('')
}

/**
 * QR edge in points for a top margin of `marginTop`: it sits in the margin
 * above the content and never overlaps it. Too small a margin means no QR
 * (`0`) rather than a code nobody can scan.
 */
export function qrSize(marginTop: number): number {
  const size = Math.min(40, marginTop - 10)
  return size >= 22 ? size : 0
}
