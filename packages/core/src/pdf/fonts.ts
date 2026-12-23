import { Font } from '@react-pdf/renderer'

/**
 * Registers the fonts used on paper. Called once before the first render.
 * On the server files are read from `assets/fonts`.
 */
let registered = false

export interface FontSource {
  family: 'NotoSans' | 'NotoSerif' | typeof MATH_FONT
  regular: string | Buffer
  bold: string | Buffer
  italic: string | Buffer
}

/** Steps in for a single character the text font lacks: √ ≤ ≈ → ∠ ⊥. */
export const MATH_FONT = 'NotoSansMath'

export function registerFonts(sources: FontSource[]): void {
  if (registered) return
  for (const source of sources) {
    Font.register({
      family: source.family,
      fonts: [
        { src: source.regular as string, fontWeight: 'normal' },
        { src: source.bold as string, fontWeight: 'bold' },
        { src: source.italic as string, fontStyle: 'italic' },
      ],
    })
  }
  // Hyphenation disabled — react-pdf hyphenates Czech badly.
  Font.registerHyphenationCallback((word) => [word])
  registered = true
}

export const FONT_FILES = {
  NotoSans: {
    regular: 'NotoSans-Regular.ttf',
    bold: 'NotoSans-Bold.ttf',
    italic: 'NotoSans-Italic.ttf',
  },
  NotoSerif: {
    regular: 'NotoSerif-Regular.ttf',
    bold: 'NotoSerif-Bold.ttf',
    italic: 'NotoSerif-Italic.ttf',
  },
  // The maths font has a single style; symbols look the same in bold and italic text.
  NotoSansMath: {
    regular: 'NotoSansMath-Regular.ttf',
    bold: 'NotoSansMath-Regular.ttf',
    italic: 'NotoSansMath-Regular.ttf',
  },
} as const
