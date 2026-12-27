import JSZip from 'jszip'
import { t } from '../i18n'
import { defineMasters, drawSlide, HEIGHT, MASTER, PANEL, WIDTH } from './components'
import { deckSchema, type DeckInput, type Slide } from './schema'
import { DEFAULT_DECK_THEME, fontScale, palette, type DeckTheme } from './theme'

export * from './schema'
export * from './theme'

/** Pixels per inch below which a logo is visibly blurred on a projector. */
const LOGO_MIN_DPI = 80

/** A presentation the teacher can keep editing in PowerPoint, as PPTX bytes. */
export async function renderDeck(input: DeckInput, theme: DeckTheme = DEFAULT_DECK_THEME): Promise<Uint8Array> {
  const deck = deckSchema.parse(input)
  // Big, and only those who export a presentation need it.
  const { default: Pptx } = await import('pptxgenjs')
  const pptx = new Pptx()
  pptx.defineLayout({ name: 'wide', width: WIDTH, height: HEIGHT })
  pptx.layout = 'wide'
  pptx.title = deck.title
  pptx.company = deck.school
  pptx.theme = { headFontFace: theme.headingFont, bodyFontFace: theme.bodyFont }
  defineMasters(pptx, deck, theme)

  const cover = pptx.addSlide({ masterName: MASTER.title })
  cover.addText(deck.title, { placeholder: 'title' })
  cover.addText([deck.subtitle, deck.school].filter(Boolean).join('  ·  ') || ' ', { placeholder: 'subtitle' })
  if (theme.logo) {
    // A small logo from a website is not blown up until it blurs.
    const scale = Math.min((PANEL - 1) / theme.logo.width, 3 / theme.logo.height, 1 / LOGO_MIN_DPI)
    const [w, h] = [theme.logo.width * scale, theme.logo.height * scale]
    cover.addImage({ data: theme.logo.data, x: WIDTH - (PANEL + w) / 2, y: (HEIGHT - h) / 2, w, h, altText: deck.school })
  }

  let section = 0
  for (const content of deck.slides) {
    if (content.kind === 'section') section += 1
    const notes = speakerNotes(content)
    const slide = drawSlide(pptx, content, theme, section)
    if (notes) slide.addNotes(notes)
  }
  return withTheme((await pptx.write({ outputType: 'uint8array' })) as Uint8Array, theme)
}

/** What the teacher says, the answer to a question, and where the slide comes from. */
function speakerNotes(content: Slide): string {
  const { origin } = content
  return [
    content.kind === 'question' ? t('core:slides.answer', { answer: content.answer }) : '',
    content.notes,
    origin?.kind === 'kept' ? t('core:slides.kept', { slides: origin.slides.join(', ') }) : '',
    origin?.kind === 'updated'
      ? t('core:slides.updated', { slides: origin.slides.join(', '), change: origin.change, source: origin.source })
      : '',
    origin?.kind === 'added' ? t('core:slides.added', { source: origin.source }) : '',
  ]
    .filter(Boolean)
    .join('\n\n')
}

/** The library always writes the Office palette; this puts the school's in its place and fits the text to its font. */
async function withTheme(file: Uint8Array, theme: DeckTheme): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(file)
  const colors = Object.entries({ ...palette(theme), hlink: theme.brand, folHlink: theme.brand })
  const scheme = `<a:clrScheme name="${escapeXml(theme.name)}">${colors
    .map(([name, hex]) => `<a:${name}><a:srgbClr val="${hex.slice(1).toUpperCase()}"/></a:${name}>`)
    .join('')}</a:clrScheme>`
  for (const path of Object.keys(zip.files).filter((name) => /^ppt\/theme\/theme\d+\.xml$/.test(name))) {
    const xml = await zip.file(path)!.async('string')
    zip.file(path, xml.replace(/<a:clrScheme[\s\S]*?<\/a:clrScheme>/, () => scheme))
  }
  const scale = fontScale(theme)
  if (scale !== 1) {
    for (const path of Object.keys(zip.files).filter((name) => /^ppt\/(slides|slideLayouts)\/[^/]+\.xml$/.test(name))) {
      const xml = await zip.file(path)!.async('string')
      zip.file(path, xml.replace(/(<a:(?:rPr|defRPr|endParaRPr)\b[^>]*? sz=")(\d+)"/g, (_, start: string, size: string) => `${start}${Math.round((Number(size) * scale) / 100) * 100}"`))
    }
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}

const escapeXml = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;')
