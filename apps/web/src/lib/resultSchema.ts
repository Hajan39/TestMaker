import { z } from 'zod'
import { t } from '@testmaker/core/i18n'

export const MAX_PUPILS = 200

/** One class's result as the form sends it and the API accepts it. */
export const resultInputSchema = z
  .object({
    /** Set when correcting an already saved record. */
    id: z.string().min(1).optional(),
    label: z.string().trim().min(1, { error: () => t('tests:results.labelRequired') }).max(60),
    pupils: z.number().int().min(1).max(MAX_PUPILS),
    /** Test item id → pupils without full points. */
    wrong: z.record(z.string(), z.number().int().min(0).max(MAX_PUPILS)),
  })
  .refine(({ pupils, wrong }) => Object.values(wrong).every((count) => count <= pupils), {
    error: () => t('tests:results.tooManyWrong'),
    path: ['pupils'],
  })
export type ResultInput = z.infer<typeof resultInputSchema>
