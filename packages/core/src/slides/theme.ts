import { z } from 'zod'

const color = z.string().regex(/^#[0-9a-f]{6}$/i)

/**
 * Look of a school's presentations: a handful of colours and two fonts, all
 * the rest is derived. A new school is new data here, not a new component.
 */
export const deckThemeSchema = z.object({
  name: z.string().trim().min(1).max(60),
  /** Main colour: title slide, headings of columns, numbers. */
  brand: color,
  /** Second colour, for what should stand out: interesting facts, questions. */
  accent: color,
  ink: color.default('#14161a'),
  paper: color.default('#ffffff'),
  /** Fonts every school computer has; they are not embedded in the file. */
  headingFont: z.string().max(60).default('Calibri'),
  bodyFont: z.string().max(60).default('Calibri'),
  /** `data:` address of the logo with its size in pixels. */
  logo: z
    .object({ data: z.string().regex(/^data:image\/(png|jpeg);base64,./), width: z.number().positive(), height: z.number().positive() })
    .nullable()
    .default(null),
})
export type DeckTheme = z.infer<typeof deckThemeSchema>
export type DeckThemeInput = z.input<typeof deckThemeSchema>

/**
 * How much smaller a font has to be to take the room Calibri takes: the sizes
 * and length limits of slides are measured with Calibri.
 */
const FONT_SCALE: Record<string, number> = { calibri: 1, arial: 0.9, tahoma: 0.88, 'segoe ui': 0.9, 'trebuchet ms': 0.9, verdana: 0.78 }

/** An unknown font is taken for a wide one. */
export const fontScale = (theme: DeckTheme): number =>
  Math.min(...[theme.headingFont, theme.bodyFont].map((font) => FONT_SCALE[font.toLowerCase()] ?? 0.8))

/** Until a school has its own: the colours of the app. */
export const DEFAULT_DECK_THEME: DeckTheme = deckThemeSchema.parse({ name: 'TestMaker', brand: '#0d7355', accent: '#e8a33d' })

const channels = (hex: string) => [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16))

/** `share` of `a` mixed into `b`. */
export function mix(a: string, b: string, share: number): string {
  const [from, to] = [channels(a), channels(b)]
  return `#${from.map((value, index) => Math.round(value * share + to[index]! * (1 - share)).toString(16).padStart(2, '0')).join('')}`
}

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((value) => {
    const share = value / 255
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

/** Contrast ratio of two colours as WCAG counts it. */
export function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light! + 0.05) / (dark! + 0.05)
}

/** The colour itself, or darkened just enough to be read as text on paper. */
export function readableOnPaper(hex: string, theme: DeckTheme): string {
  let result = hex
  for (let share = 0.95; contrast(result, theme.paper) < 4.5 && share > 0; share -= 0.05) result = mix(hex, theme.ink, share)
  return result
}

/**
 * The colours of the file's own palette. Components only name them, so the
 * teacher recolours the whole presentation in PowerPoint (Návrh → Varianty).
 */
export function palette(theme: DeckTheme) {
  return {
    dk1: theme.ink,
    lt1: theme.paper,
    /** Quiet text. */
    dk2: mix(theme.ink, theme.paper, 0.7),
    /** Quiet surface. */
    lt2: mix(theme.brand, theme.paper, 0.09),
    accent1: theme.brand,
    accent2: theme.accent,
    /** Brand as text. */
    accent3: readableOnPaper(theme.brand, theme),
    /** Surface of what stands out. */
    accent4: mix(theme.accent, theme.paper, 0.2),
    /** Lines. */
    accent5: mix(theme.brand, theme.paper, 0.3),
    accent6: mix(theme.brand, theme.ink, 0.75),
  }
}

/** Whether light or dark text is better read on the colour. */
export const textOn = (hex: string, theme: DeckTheme): 'bg1' | 'tx1' =>
  contrast(hex, theme.paper) >= contrast(hex, theme.ink) || contrast(hex, theme.paper) >= 4.5 ? 'bg1' : 'tx1'
