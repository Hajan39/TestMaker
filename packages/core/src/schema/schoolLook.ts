import { z } from 'zod'
import { mix, readableOn } from './colors'
import { hexColor, type TemplateConfig } from './template'

/**
 * Colours and logo of a school as the manager enters them; everything else is
 * derived. One place for whatever carries the school's look — today the
 * printed templates.
 */
export const schoolLookSchema = z.object({
  /** Main colour: titles, section bands, question numbers. */
  brand: hexColor,
  /** Second colour: its light tint fills the boxes. */
  accent: hexColor,
  /** Logo in the `assets` table; `ratio` is width divided by height. */
  logo: z
    .object({ assetId: z.string().min(1).max(64), ratio: z.number().min(0.1).max(10) })
    .nullable()
    .default(null),
})
export type SchoolLook = z.infer<typeof schoolLookSchema>

/** What the form starts from before the school has its own: the colours of the app. */
export const INITIAL_SCHOOL_LOOK: SchoolLook = { brand: '#0d7355', accent: '#e8a33d', logo: null }

/**
 * A template that prints in the school's look gets its colours and logo;
 * others stay as they are. Without a look it keeps its plain colours, so a
 * test composed earlier still prints after the school removed its look.
 */
export function applySchoolLook(config: TemplateConfig, look: SchoolLook | null): TemplateConfig {
  if (config.schoolLook === 'none' || !look) return config
  return {
    ...config,
    schoolLook: 'set',
    theme: {
      ...config.theme,
      // White text on it and the colour itself on white are both readable.
      accent: readableOn(look.brand),
      accentSoft: mix(look.accent, '#ffffff', 0.2),
      border: mix(look.brand, '#ffffff', 0.45),
    },
    header: { ...config.header, logo: look.logo },
  }
}
