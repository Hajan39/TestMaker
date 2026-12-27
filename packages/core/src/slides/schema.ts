import { z } from 'zod'

/**
 * Content of a presentation. Says what is on a slide, never how it looks:
 * the look belongs to `DeckTheme` and the components in `components.ts`.
 * The length limits are what fits a slide readable from the last row.
 */

const line = (max: number) => z.string().trim().min(1).max(max)

/**
 * Where the slide comes from, so that nothing of an older presentation gets
 * lost and nothing new passes unnoticed. Written into the speaker notes.
 */
export const slideOriginSchema = z.discriminatedUnion('kind', [
  /** Taken over from these slides of the older presentation. */
  z.object({ kind: z.literal('kept'), slides: z.array(z.number().int().min(1)).min(1) }),
  /** Taken over, but some fact was brought up to date. */
  z.object({
    kind: z.literal('updated'),
    slides: z.array(z.number().int().min(1)).min(1),
    change: line(300),
    source: line(300),
  }),
  z.object({ kind: z.literal('added'), source: line(300) }),
])

const imageSchema = z.object({
  /** `data:image/png;base64,…` or JPEG */
  data: z.string().regex(/^data:image\/(png|jpeg);base64,./),
  width: z.number().positive(),
  height: z.number().positive(),
  alt: line(200),
  credit: z.string().trim().max(120).default(''),
})

const base = { title: line(80), notes: z.string().trim().max(3000).default(''), origin: slideOriginSchema.optional() }

/** Longest cell by the number of columns: two lines at the size the table is drawn in. */
const CELL_MAX: Record<number, number> = { 2: 70, 3: 45, 4: 32, 5: 24 }
/** Longest line of a column when there are three of them. */
const NARROW_ITEM_MAX = 55

export const slideSchema = z.discriminatedUnion('kind', [
  z.object({ ...base, kind: z.literal('section') }),
  z.object({ ...base, kind: z.literal('goals'), items: z.array(line(110)).min(2).max(4) }),
  z.object({ ...base, kind: z.literal('points'), items: z.array(line(140)).min(1).max(6), image: imageSchema.optional() }),
  z
    .object({
      ...base,
      kind: z.literal('compare'),
      columns: z.array(z.object({ heading: line(22), items: z.array(line(90)).min(1).max(5) })).min(2).max(3),
    })
    .refine(({ columns }) => columns.length < 3 || columns.every(({ items }) => items.every((item) => item.length <= NARROW_ITEM_MAX))),
  z
    .object({ ...base, kind: z.literal('table'), head: z.array(line(70)).min(2).max(5), rows: z.array(z.array(z.string().trim())).min(1).max(6) })
    .refine(({ head, rows }) => [head, ...rows].every((row) => row.length === head.length && row.every((cell) => cell.length <= CELL_MAX[head.length]!))),
  z.object({ ...base, kind: z.literal('steps'), steps: z.array(z.object({ heading: line(22), text: line(90) })).min(3).max(5) }),
  z.object({ ...base, kind: z.literal('terms'), terms: z.array(z.object({ term: line(24), meaning: line(150) })).min(2).max(4) }),
  /** Something interesting beyond the syllabus. */
  z.object({ ...base, title: line(45), kind: z.literal('fact'), text: line(260) }),
  /** For the class to talk about; the answer is only in the notes. */
  z.object({ ...base, kind: z.literal('question'), answer: line(500) }),
  z.object({ ...base, kind: z.literal('summary'), items: z.array(line(110)).min(2).max(5) }),
])
export type Slide = z.infer<typeof slideSchema>

export const deckSchema = z.object({
  title: line(70),
  subtitle: z.string().trim().max(120).default(''),
  school: z.string().trim().max(80).default(''),
  slides: z.array(slideSchema).min(1).max(60),
})
export type Deck = z.infer<typeof deckSchema>
export type DeckInput = z.input<typeof deckSchema>

/** Slides of the older presentation (of `total`) that no new slide carries on. */
export function droppedSlides(deck: Deck, total: number): number[] {
  const kept = new Set(deck.slides.flatMap(({ origin }) => (origin && origin.kind !== 'added' ? origin.slides : [])))
  return Array.from({ length: total }, (_, index) => index + 1).filter((number) => !kept.has(number))
}
