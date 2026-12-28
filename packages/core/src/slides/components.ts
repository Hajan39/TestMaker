import type PptxGenJS from 'pptxgenjs'
import { t } from '../i18n'
import type { Deck, Slide } from './schema'
import { textOn, type DeckTheme } from './theme'

/**
 * Building blocks of slides. Everything is real text, tables and shapes, so
 * the teacher can rewrite it. Colours are names from the file's palette
 * (`palette()`), never values. Sizes are inches on a 13.33 × 7.5 slide.
 */

export { PANEL }
export const WIDTH = 13.333
export const HEIGHT = 7.5
const MARGIN = 0.75
const INNER = WIDTH - 2 * MARGIN
/** Top and height of the area below the title. */
const TOP = 1.85
const BODY = 4.75
const GAP = 0.3

const HEADING = '+mj-lt'
const TEXT = '+mn-lt'

type Pptx = PptxGenJS
type PptxSlide = PptxGenJS.Slide
type Kind<K extends Slide['kind']> = Extract<Slide, { kind: K }>
interface Context {
  theme: DeckTheme
  slide: PptxSlide
}

/** Layout names as PowerPoint lists them, stored in the file. */
export const MASTER = { title: 'Titulní', section: 'Část', content: 'Obsah', fact: 'Zajímavost', question: 'Otázka' } as const
/** Width of the coloured panel of the title slide and of a new part. */
const PANEL = 3.6

/** Slide layouts; the teacher finds them in PowerPoint under New Slide. */
export function defineMasters(pptx: Pptx, deck: Deck, theme: DeckTheme): void {
  const onBrand = textOn(theme.brand, theme)
  const heading = { type: 'title', fontFace: HEADING, bold: true, align: 'left', margin: 0 } as const
  const footer = [deck.school, deck.title].filter(Boolean).join('  ·  ')
  const foot = (color: 'tx1' | 'tx2') => [
    { text: { text: footer, options: { x: MARGIN, y: 6.95, w: 9, h: 0.3, fontFace: TEXT, fontSize: 11, color, margin: 0 } } },
  ]
  const slideNumber = (color: 'tx1' | 'tx2') =>
    ({ x: WIDTH - MARGIN - 0.8, y: 6.95, w: 0.8, h: 0.3, fontFace: TEXT, fontSize: 11, color, align: 'right', margin: 0 }) as const

  pptx.defineSlideMaster({
    title: MASTER.title,
    background: { color: 'accent1' },
    objects: [
      // With a logo the panel is quiet, so that the logo's own colours hold.
      { rect: { x: WIDTH - PANEL, y: 0, w: PANEL, h: HEIGHT, fill: { color: theme.logo ? 'bg1' : 'accent2' } } },
      { placeholder: { options: { ...heading, name: 'title', x: MARGIN, y: 1.2, w: WIDTH - PANEL - 2 * MARGIN, h: 3.3, fontSize: 60, color: onBrand, valign: 'bottom' }, text: '' } },
      {
        placeholder: {
          options: { name: 'subtitle', type: 'body', x: MARGIN, y: 4.75, w: WIDTH - PANEL - 2 * MARGIN, h: 1, fontFace: TEXT, fontSize: 24, color: onBrand, margin: 0, valign: 'top' },
          text: '',
        },
      },
    ],
  })
  pptx.defineSlideMaster({
    title: MASTER.section,
    background: { color: 'bg2' },
    objects: [
      { rect: { x: 0, y: 0, w: PANEL, h: HEIGHT, fill: { color: 'accent1' } } },
      { placeholder: { options: { ...heading, name: 'title', x: PANEL + MARGIN, y: 2.1, w: WIDTH - PANEL - 2 * MARGIN, h: 3.3, fontSize: 48, color: 'tx1', valign: 'middle' }, text: '' } },
    ],
    slideNumber: slideNumber('tx2'),
  })
  const title = { ...heading, name: 'title', x: MARGIN, y: 0.55, w: INNER, h: 1, fontSize: 38, valign: 'middle' } as const
  pptx.defineSlideMaster({
    title: MASTER.content,
    background: { color: 'bg1' },
    objects: [{ placeholder: { options: { ...title, color: 'accent3' }, text: '' } }, ...foot('tx2')],
    slideNumber: slideNumber('tx2'),
  })
  pptx.defineSlideMaster({
    title: MASTER.fact,
    background: { color: 'accent4' },
    objects: [{ placeholder: { options: { ...title, y: 0.85, color: 'tx1' }, text: '' } }, ...foot('tx1')],
    slideNumber: slideNumber('tx1'),
  })
  pptx.defineSlideMaster({
    title: MASTER.question,
    background: { color: 'accent4' },
    objects: [{ placeholder: { options: { ...title, y: 1.5, w: INNER * 0.9, h: 4.6, fontSize: 54, color: 'tx1' }, text: '' } }, ...foot('tx1')],
    slideNumber: slideNumber('tx1'),
  })
}

/** Fewer words may be bigger; the last row of the class has to read it. */
function textSize(texts: string[], sizes: [few: number, some: number, many: number], limits: [number, number]): number {
  const length = texts.join(' ').length
  return length <= limits[0] ? sizes[0] : length <= limits[1] ? sizes[1] : sizes[2]
}

function bullets(items: string[], fontSize: number): PptxGenJS.TextProps[] {
  return items.map((text) => ({
    text,
    options: { bullet: { indent: 20 }, breakLine: true, paraSpaceAfter: 10, fontFace: TEXT, fontSize, color: 'tx1' },
  }))
}

/** A number in a circle. */
function badge({ slide, theme }: Context, number: number, x: number, y: number, size: number): void {
  slide.addText(String(number), {
    shape: 'ellipse', x, y, w: size, h: size, fill: { color: 'accent1' }, color: textOn(theme.brand, theme),
    fontFace: HEADING, fontSize: Math.round(size * 32), bold: true, align: 'center', valign: 'middle', margin: 0,
  })
}

/** Numbered lines one below another: goals and the summary. */
function numbered(context: Context, items: string[]): void {
  const row = Math.min(BODY / items.length, 1.5)
  items.forEach((text, index) => {
    const y = TOP + index * row
    badge(context, index + 1, MARGIN, y + (row - 0.8) / 2, 0.8)
    context.slide.addText(text, {
      x: MARGIN + 1.2, y, w: INNER - 1.2, h: row, fontFace: TEXT, fontSize: items.length > 4 ? 24 : 28, color: 'tx1', valign: 'middle', margin: 0,
    })
  })
}

function points({ slide }: Context, { items, image }: Kind<'points'>): void {
  const width = image ? INNER * 0.52 : INNER
  slide.addText(bullets(items, textSize(items, [32, 26, 20], image ? [110, 230] : [220, 440])), {
    x: MARGIN, y: TOP, w: width, h: BODY, valign: 'top', margin: 0,
  })
  if (!image) return
  const box = { w: INNER - width - GAP * 2, h: BODY - 0.4 }
  const scale = Math.min(box.w / image.width, box.h / image.height)
  const [w, h] = [image.width * scale, image.height * scale]
  const x = WIDTH - MARGIN - box.w + (box.w - w) / 2
  slide.addImage({ data: image.data, x, y: TOP, w, h, altText: image.alt })
  if (image.credit) {
    slide.addText(image.credit, { x, y: TOP + h + 0.08, w: Math.max(w, 2), h: 0.3, fontFace: TEXT, fontSize: 11, color: 'tx2', margin: 0 })
  }
}

function compare({ slide, theme }: Context, { columns }: Kind<'compare'>): void {
  const w = (INNER - GAP * (columns.length - 1)) / columns.length
  const fontSize = Math.min(...columns.map(({ items }) => textSize(items, [28, 24, 18], columns.length === 2 ? [110, 200] : [60, 110])))
  // Cards of one height that end soon after the longest one.
  const lines = Math.max(...columns.map(({ items }) => items.reduce((sum, text) => sum + Math.ceil((text.length * fontSize * 0.0075) / (w - 0.7)), 0)))
  const h = Math.min(BODY - 0.8, Math.max(2.4, lines * fontSize * 0.0175 + columns[0]!.items.length * 0.14 + 0.5))
  columns.forEach(({ heading, items }, index) => {
    const x = MARGIN + index * (w + GAP)
    slide.addText(heading, {
      shape: 'rect', x, y: TOP, w, h: 0.8, fill: { color: 'accent1' }, color: textOn(theme.brand, theme),
      fontFace: HEADING, fontSize: 26, bold: true, valign: 'middle', margin: [14, 14, 0, 0],
    })
    slide.addText(bullets(items, fontSize), {
      shape: 'rect', x, y: TOP + 0.8, w, h, fill: { color: 'bg2' }, valign: 'top', margin: [14, 14, 8, 14],
    })
  })
}

function table({ slide, theme }: Context, { head, rows }: Kind<'table'>): void {
  const fontSize = rows.length > 5 || head.length > 4 ? 18 : 20
  const border: PptxGenJS.BorderProps = { type: 'solid', pt: 1, color: 'accent5' }
  const none: PptxGenJS.BorderProps = { type: 'none' }
  const border4: [typeof none, typeof none, typeof none, typeof none] = [none, none, border, none]
  const cell: PptxGenJS.TableCellProps = { fontFace: TEXT, fontSize, valign: 'middle', margin: [0.05, 0.12, 0.05, 0.12] }
  slide.addTable(
    [
      head.map((text) => ({ text, options: { ...cell, bold: true, color: textOn(theme.brand, theme), fill: { color: 'accent1' } } })),
      ...rows.map((row) =>
        row.map((text, index) => ({ text, options: { ...cell, bold: index === 0, color: 'tx1', border: border4 } })),
      ),
    ],
    { x: MARGIN, y: TOP, w: INNER, rowH: Math.min(BODY / (rows.length + 1), 0.95) },
  )
}

function steps(context: Context, { steps: list }: Kind<'steps'>): void {
  const { slide } = context
  const w = (INNER - GAP * (list.length - 1)) / list.length
  const size = 1.1
  const many = list.length > 4 || list.some(({ text }) => text.length > 50)
  // One line behind all the circles says that the order matters.
  slide.addShape('line', { x: MARGIN + size / 2, y: TOP + 0.3 + size / 2, w: (w + GAP) * (list.length - 1), h: 0, line: { color: 'accent5', width: 3 } })
  list.forEach(({ heading, text }, index) => {
    const x = MARGIN + index * (w + GAP)
    badge(context, index + 1, x, TOP + 0.3, size)
    slide.addText(heading, { x, y: TOP + 1.65, w, h: 0.85, fontFace: HEADING, fontSize: many ? 22 : 24, bold: true, color: 'tx1', valign: 'top', margin: 0 })
    slide.addText(text, { x, y: TOP + 2.55, w, h: BODY - 2.55, fontFace: TEXT, fontSize: many ? 18 : 24, color: 'tx1', valign: 'top', margin: 0 })
  })
}

function terms({ slide }: Context, { terms: list }: Kind<'terms'>): void {
  const row = Math.min(BODY / list.length, 1.5)
  const fontSize = list.length > 3 ? 22 : 24
  list.forEach(({ term, meaning }, index) => {
    const y = TOP + index * row
    slide.addText(term, { x: MARGIN, y, w: 3.4, h: row, fontFace: HEADING, fontSize: 28, bold: true, color: 'accent3', valign: 'middle', margin: 0 })
    slide.addText(meaning, { x: MARGIN + 3.7, y, w: INNER - 3.7, h: row, fontFace: TEXT, fontSize, color: 'tx1', valign: 'middle', margin: 0 })
    if (index > 0) slide.addShape('line', { x: MARGIN, y, w: INNER, h: 0, line: { color: 'accent5', width: 1 } })
  })
}

/** What kind of a slide it is, above the title. */
function eyebrow({ slide }: Context, text: string): void {
  slide.addText(text, { x: MARGIN, y: 0.5, w: INNER, h: 0.4, fontFace: TEXT, fontSize: 20, bold: true, color: 'tx1', margin: 0 })
}

/** Draws one slide and returns it for the notes. */
export function drawSlide(pptx: Pptx, content: Slide, theme: DeckTheme, sectionNumber: number): PptxSlide {
  const { kind } = content
  const slide = pptx.addSlide({ masterName: kind === 'section' || kind === 'fact' || kind === 'question' ? MASTER[kind] : MASTER.content })
  slide.addText(content.title, { placeholder: 'title' })
  const context: Context = { slide, theme }
  switch (content.kind) {
    case 'section':
      slide.addText(String(sectionNumber), {
        x: 0, y: 2.1, w: PANEL, h: 3.3, fontFace: HEADING, fontSize: 138, bold: true, color: textOn(theme.brand, theme), align: 'center', valign: 'middle', margin: 0,
      })
      break
    case 'goals':
    case 'summary':
      numbered(context, content.items)
      break
    case 'points':
      points(context, content)
      break
    case 'compare':
      compare(context, content)
      break
    case 'table':
      table(context, content)
      break
    case 'steps':
      steps(context, content)
      break
    case 'terms':
      terms(context, content)
      break
    case 'fact':
      eyebrow(context, t('core:slides.fact'))
      slide.addText(content.text, {
        x: MARGIN, y: TOP + 0.3, w: INNER * 0.9, h: BODY - 0.3, fontFace: TEXT, fontSize: textSize([content.text], [44, 38, 32], [110, 190]), color: 'tx1', valign: 'top', margin: 0,
      })
      break
    case 'question':
      eyebrow(context, t('core:slides.question'))
      break
  }
  return slide
}
