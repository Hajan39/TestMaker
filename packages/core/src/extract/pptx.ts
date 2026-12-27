import type JSZip from 'jszip'
import { t } from '../i18n'
import { openArchive, readXml } from './archive'
import { ExtractionError, normalizeText, type ExtractionResult } from './types'

const MAIN = 'ppt/presentation.xml'

/**
 * PPTX — a ZIP with one XML per slide. Slides keep their order, boundaries
 * and speaker notes in the same form as `extractOdf` writes them, so the
 * same presentation exported both ways reads the same.
 */
export async function extractPptx(data: ArrayBuffer | Uint8Array): Promise<ExtractionResult> {
  const zip = await openArchive(data)
  const paths = await slidePaths(zip)
  const slides: string[] = []
  for (const [index, path] of paths.entries()) {
    const slide = await readXml(zip, path)
    if (!slide) continue
    const notesPath = (await relations(zip, path)).find((relation) => relation.type.endsWith('/notesSlide'))?.target
    const notesDoc = notesPath ? await readXml(zip, notesPath) : null
    const notes = notesDoc ? shapesText(notesDoc, (shape) => placeholder(shape) === 'body') : ''
    const parts = [`— Slide ${index + 1} —`, shapesText(slide)]
    if (notes) parts.push(`Poznámky: ${notes}`)
    slides.push(parts.filter(Boolean).join('\n'))
  }
  return { text: normalizeText(slides.join('\n\n')), pageCount: paths.length, needsOcr: false }
}

/** Slides in the order they are shown, which is not the order of the file names. */
async function slidePaths(zip: JSZip): Promise<string[]> {
  const main = await readXml(zip, MAIN)
  if (!main) throw new ExtractionError(t('core:extract.missingPart', { part: MAIN }))
  const targets = new Map((await relations(zip, MAIN)).map((relation) => [relation.id, relation.target]))
  return Array.from(main.getElementsByTagName('p:sldId')).flatMap((slide) => targets.get(slide.getAttribute('r:id') ?? '') ?? [])
}

/** What a part refers to, with paths from the root of the archive. */
async function relations(zip: JSZip, path: string): Promise<{ id: string; type: string; target: string }[]> {
  const [, folder, name] = /^(.*\/)([^/]+)$/.exec(path)!
  const doc = await readXml(zip, `${folder}_rels/${name}.rels`)
  return Array.from(doc?.getElementsByTagName('Relationship') ?? []).map((relation) => ({
    id: relation.getAttribute('Id') ?? '',
    type: relation.getAttribute('Type') ?? '',
    // Resolves `../notesSlides/x.xml` as well as `/ppt/slides/x.xml`.
    target: new URL(relation.getAttribute('Target') ?? '', `file:///${folder}`).pathname.slice(1),
  }))
}

const placeholder = (shape: Element) => shape.getElementsByTagName('p:ph')[0]?.getAttribute('type') ?? null

/** Numbers, dates and footers repeat on every slide and say nothing. */
const DECORATION = new Set(['sldNum', 'dt', 'ftr', 'hdr'])

/** Texts and tables of a slide in the order the file has them. */
function shapesText(doc: Document, wanted: (shape: Element) => boolean = () => true): string {
  const blocks: string[] = []
  // The same shape once more for older programs.
  for (const copy of Array.from(doc.getElementsByTagName('mc:Fallback'))) copy.remove()
  for (const shape of Array.from(doc.getElementsByTagName('*'))) {
    if (shape.tagName === 'p:sp') {
      const kind = placeholder(shape)
      if ((kind && DECORATION.has(kind)) || !wanted(shape)) continue
      const text = paragraphs(shape).join('\n').trim()
      if (text) blocks.push(kind === 'title' || kind === 'ctrTitle' ? `## ${text}` : text)
    } else if (shape.tagName === 'a:tbl') {
      for (const row of Array.from(shape.getElementsByTagName('a:tr'))) {
        blocks.push(
          Array.from(row.getElementsByTagName('a:tc'))
            .map((cell) => paragraphs(cell).join(' ').trim())
            .join(' | '),
        )
      }
    }
  }
  return blocks.join('\n')
}

function paragraphs(root: Element): string[] {
  return Array.from(root.getElementsByTagName('a:p')).map((paragraph) =>
    Array.from(paragraph.getElementsByTagName('*'))
      .map((node) => (node.tagName === 'a:t' ? (node.textContent ?? '') : node.tagName === 'a:br' ? '\n' : ''))
      .join(''),
  )
}
