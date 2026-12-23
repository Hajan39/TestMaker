import 'server-only'
import { cache } from 'react'
import { and, eq } from 'drizzle-orm'
import { t } from '@testmaker/core/i18n'
import { renderCopiesToBuffer, renderTestToBuffer } from '@testmaker/core/pdf/node'
import {
  EDITION_ID_PATTERN,
  MAX_UNIQUE_COPIES,
  copyVariant,
  newEditionId,
  type CopiesVariant,
  type PdfProtection,
} from '@testmaker/core/pdf/protection'
import type { PrintAdjustments, RenderableTest } from '@testmaker/core/schema'
import { db, pdfEditions, schools } from '@/db'
import { newId } from './ids'
import { loadRenderableTest } from './tests'
import type { Scope } from './user'

/** Path of the public notice page an edition's QR leads to. */
export function editionPath(editionId: string): string {
  return `/vydani/${editionId}`
}

/** Whether the scope's school protects test PDFs — the download menu says so. */
export async function schoolProtectsPdf(scope: Scope): Promise<boolean> {
  const [school] = await db
    .select({ on: schools.pdfProtection })
    .from(schools)
    .where(eq(schools.id, scope.schoolId))
    .limit(1)
  return school?.on ?? false
}

/**
 * What the download menus need to know: whether new PDFs are protected
 * (`on`) and whether there is an access history to look at (`history`) — the
 * latter stays true after the school switches protection off, because papers
 * printed before keep recording access and the teacher must still reach it.
 */
export async function pdfProtectionState(scope: Scope): Promise<{ on: boolean; history: boolean }> {
  const on = await schoolProtectsPdf(scope)
  if (on) return { on, history: true }
  const [issued] = await db
    .select({ id: pdfEditions.id })
    .from(pdfEditions)
    .where(and(eq(pdfEditions.schoolId, scope.schoolId), eq(pdfEditions.status, 'issued')))
    .limit(1)
  return { on, history: Boolean(issued) }
}

/**
 * Issues a new PDF edition when the school has protection turned on: stores
 * the bare minimum to trace a leaked copy (id, test, school, variant, time —
 * no content, no names) and returns what the renderer draws. `null` when the
 * school has it off — the PDF then prints exactly as before.
 */
export async function issueEdition(
  scope: Scope,
  { testId, variant, origin }: { testId: string; variant: 'A' | 'B'; origin: string },
): Promise<PdfProtection | null> {
  const school = await protectingSchool(scope)
  if (!school) return null
  return storeEdition(scope, school.name, { testId, variant, origin })
}

/** The school's name when it protects PDFs; `null` with protection off. */
async function protectingSchool(scope: Scope): Promise<{ name: string } | null> {
  const [school] = await db
    .select({ name: schools.name, on: schools.pdfProtection })
    .from(schools)
    .where(eq(schools.id, scope.schoolId))
    .limit(1)
  return school?.on ? { name: school.name } : null
}

async function storeEdition(
  scope: Scope,
  schoolName: string,
  {
    testId,
    variant,
    origin,
    copy,
  }: { testId: string; variant: 'A' | 'B'; origin: string; copy?: { batchId: string; number: number; total: number } },
): Promise<PdfProtection> {
  // ~40 bits make a clash rare; the primary key catches it and we draw again.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const id = newEditionId()
    const [stored] = await db
      .insert(pdfEditions)
      .values({
        id,
        schoolId: scope.schoolId,
        testId,
        variant,
        // Reserved, not issued: it becomes an edition only once its PDF exists.
        status: 'pending',
        protected: true,
        batchId: copy?.batchId ?? null,
        copyNumber: copy?.number ?? null,
        copyTotal: copy?.total ?? null,
      })
      .onConflictDoNothing()
      .returning({ id: pdfEditions.id })
    if (stored) {
      return {
        editionId: id,
        schoolName,
        verifyUrl: `${origin}${editionPath(id)}`,
        ...(copy ? { copy: { number: copy.number, total: copy.total } } : {}),
      }
    }
  }
  throw new Error(t('tests:protection.idFailed'))
}

/**
 * The single way a test becomes a PDF — the signed-in print and the public
 * print link both come through here, so protection can never apply to one
 * and be missing from the other. `null` when the test is not visible to the scope.
 */
export async function renderTestPdf(
  scope: Scope,
  testId: string,
  options: { variant: 'A' | 'B'; withKey: boolean; filled: boolean; origin: string; adjustments?: PrintAdjustments },
): Promise<{ buffer: Buffer; title: string } | null> {
  const loaded = await loadRenderableTest(scope, testId, options)
  if (!loaded) return null
  const renderable = options.adjustments ? { ...loaded, adjustments: options.adjustments } : loaded
  // The id is reserved (`pending`) before rendering because it is printed in
  // the PDF; the primary key keeps it unique under concurrent prints. It turns
  // `issued` only when the file exists. A failed render removes it; a render
  // that never came back (a killed function) leaves it pending, which shows
  // nowhere and is swept by maintenance — a record must always stand for a
  // file someone actually received.
  const protection = await issueEdition(scope, { testId, variant: options.variant, origin: options.origin })
  try {
    const buffer = await renderTestToBuffer(protection ? { ...renderable, protection } : renderable)
    if (protection) {
      await db.update(pdfEditions).set({ status: 'issued' }).where(eq(pdfEditions.id, protection.editionId))
    }
    return { buffer, title: renderable.test.title }
  } catch (cause) {
    if (protection) {
      await db
        .delete(pdfEditions)
        .where(eq(pdfEditions.id, protection.editionId))
        .catch((error) => console.error('Failed to remove a pending edition:', error))
    }
    throw cause
  }
}

/** Above this the file would not get through the response limit on Vercel (4.5 MB). */
export const MAX_COPIES_BYTES = 4_300_000

/** Why unique copies could not be made — each with a message for the teacher. */
export class CopiesError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

/**
 * Unique copies: one PDF with `count` copies of the pupil version, each its
 * own edition (id, QR, pattern, copy number) so every paper is told apart.
 * Needs the school's protection on — without it there is nothing to tell the
 * copies apart by. All editions of the export share a `batchId`; when the
 * render fails or the file is too big, the whole batch goes, as with a single
 * print. `null` when the test is not visible to the scope.
 */
export async function renderTestCopies(
  scope: Scope,
  testId: string,
  options: { count: number; variant: CopiesVariant; origin: string },
): Promise<{ buffer: Buffer; title: string } | null> {
  const count = options.count
  if (!(Number.isInteger(count) && count >= 1 && count <= MAX_UNIQUE_COPIES)) {
    throw new CopiesError(t('tests:copies.countRange', { max: MAX_UNIQUE_COPIES }), 400)
  }
  const variants = Array.from({ length: count }, (_, index) => copyVariant(options.variant, index))
  const renderables = new Map<'A' | 'B', RenderableTest>()
  for (const variant of new Set(variants)) {
    const renderable = await loadRenderableTest(scope, testId, { variant, withKey: false, filled: false })
    if (!renderable) return null
    renderables.set(variant, renderable)
  }
  const school = await protectingSchool(scope)
  if (!school) throw new CopiesError(t('tests:copies.protectionOff'), 400)

  const batchId = newId()
  try {
    const copies: RenderableTest[] = []
    for (const [index, variant] of variants.entries()) {
      const protection = await storeEdition(scope, school.name, {
        testId,
        variant,
        origin: options.origin,
        copy: { batchId, number: index + 1, total: count },
      })
      copies.push({ ...renderables.get(variant)!, protection })
    }
    const buffer = await renderCopiesToBuffer(copies)
    if (buffer.length > MAX_COPIES_BYTES) {
      const fits = Math.max(1, Math.floor((count * MAX_COPIES_BYTES) / buffer.length))
      throw new CopiesError(t('tests:copies.tooBig', { count: fits }), 413)
    }
    // The whole batch is issued at once: either every copy counts or none.
    await db.update(pdfEditions).set({ status: 'issued' }).where(eq(pdfEditions.batchId, batchId))
    return { buffer, title: copies[0]!.test.title }
  } catch (cause) {
    // A record must always stand for a paper someone actually received.
    await db
      .delete(pdfEditions)
      .where(eq(pdfEditions.batchId, batchId))
      .catch((error) => console.error('Failed to remove a pending batch of editions:', error))
    throw cause
  }
}

/**
 * What the public notice page may say about an edition: only that it exists,
 * when it was issued and whether its QR records access. That last part is the
 * edition's own (`protected`, set when it was printed), not the school's
 * current switch — turning protection off later must not silence papers that
 * are already in pupils' hands. An edition whose PDF was never finished
 * (`pending`) is as good as unknown. Never the test, the school or the
 * answers — the page is open to anyone holding a photo of the paper.
 *
 * Cached per request: the page and its metadata ask the same question.
 */
export const loadEditionNotice = cache(
  async (editionId: string): Promise<{ createdAt: string; tracked: boolean } | null> => {
    if (!EDITION_ID_PATTERN.test(editionId)) return null
    const [row] = await db
      .select({ createdAt: pdfEditions.createdAt, tracked: pdfEditions.protected })
      .from(pdfEditions)
      .where(and(eq(pdfEditions.id, editionId), eq(pdfEditions.status, 'issued')))
      .limit(1)
    return row ?? null
  },
)
