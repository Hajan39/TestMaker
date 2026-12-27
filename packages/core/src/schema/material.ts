import { z } from 'zod'

/** Material after text extraction in the browser — only the text goes to the server, not the binary. */
export const extractedMaterialSchema = z.object({
  /** Relative path from the chosen folder, e.g. `PŘÍRODOPIS/8. ročník/Buňka.pdf`. */
  relativePath: z.string().min(1).max(2000),
  fileName: z.string().min(1).max(500),
  subject: z.string().min(1),
  /** Grade; null for subjects without grades. */
  grade: z.string().nullable(),
  topic: z.string().min(1),
  mimeType: z.string().default('application/octet-stream'),
  sizeBytes: z.number().int().min(0),
  /** A request over 4.5 MB does not get here anyway; this holds outside Vercel too. */
  text: z.string().max(4_500_000),
  pageCount: z.number().int().min(0).nullable(),
  /** Text is suspiciously short → probably a scan, waiting for OCR (phase 2). */
  needsOcr: z.boolean().default(false),
  /** SHA-256 of the extracted text, prevents duplicate imports. */
  contentHash: z.string().min(8),
})

export type ExtractedMaterial = z.infer<typeof extractedMaterialSchema>

export const importBatchSchema = z.object({
  materials: z.array(extractedMaterialSchema).min(1).max(50),
  /** When set, all materials go straight here — the subject/grade/topic fields are ignored. */
  topicId: z.string().min(1).optional(),
  /** The same for a topic given by its grade and name; made when the grade has none. */
  place: z.object({ gradeId: z.string().min(1), name: z.string().trim().min(1).max(200) }).optional(),
})

export interface Material {
  id: string
  topicId: string
  fileName: string
  relativePath: string
  mimeType: string
  sizeBytes: number
  text: string
  charCount: number
  pageCount: number | null
  needsOcr: boolean
  contentHash: string
  createdAt: string
}
