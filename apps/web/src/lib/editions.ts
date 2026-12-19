import 'server-only'
import { eq } from 'drizzle-orm'
import { t } from '@testmaker/core/i18n'
import { renderTestToBuffer } from '@testmaker/core/pdf/node'
import { EDITION_ID_PATTERN, newEditionId, type PdfProtection } from '@testmaker/core/pdf/protection'
import { db, pdfEditions, schools } from '@/db'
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
 * Issues a new PDF edition when the school has protection turned on: stores
 * the bare minimum to trace a leaked copy (id, test, school, variant, time —
 * no content, no names) and returns what the renderer draws. `null` when the
 * school has it off — the PDF then prints exactly as before.
 */
export async function issueEdition(
  scope: Scope,
  { testId, variant, origin }: { testId: string; variant: 'A' | 'B'; origin: string },
): Promise<PdfProtection | null> {
  const [school] = await db
    .select({ name: schools.name, on: schools.pdfProtection })
    .from(schools)
    .where(eq(schools.id, scope.schoolId))
    .limit(1)
  if (!school?.on) return null

  // ~40 bits make a clash rare; the primary key catches it and we draw again.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const id = newEditionId()
    const [stored] = await db
      .insert(pdfEditions)
      .values({ id, schoolId: scope.schoolId, testId, variant })
      .onConflictDoNothing()
      .returning({ id: pdfEditions.id })
    if (stored) return { editionId: id, schoolName: school.name, verifyUrl: `${origin}${editionPath(id)}` }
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
  options: { variant: 'A' | 'B'; withKey: boolean; filled: boolean; origin: string },
): Promise<{ buffer: Buffer; title: string } | null> {
  const renderable = await loadRenderableTest(scope, testId, options)
  if (!renderable) return null
  // The id is stored before rendering because it is printed in the PDF; the
  // primary key is what keeps it unique under concurrent prints. When the
  // render fails no PDF exists, so its record goes too — a record must always
  // stand for a file someone actually received.
  const protection = await issueEdition(scope, { testId, variant: options.variant, origin: options.origin })
  try {
    const buffer = await renderTestToBuffer(protection ? { ...renderable, protection } : renderable)
    return { buffer, title: renderable.test.title }
  } catch (cause) {
    if (protection) await db.delete(pdfEditions).where(eq(pdfEditions.id, protection.editionId))
    throw cause
  }
}

/**
 * What the public notice page may say about an edition: only that it exists,
 * when it was issued and whether its school records access now (protection
 * on). Never the test, the school or the answers — the page is open to anyone
 * holding a photo of the paper.
 */
export async function loadEditionNotice(editionId: string): Promise<{ createdAt: string; tracked: boolean } | null> {
  if (!EDITION_ID_PATTERN.test(editionId)) return null
  const [row] = await db
    .select({ createdAt: pdfEditions.createdAt, tracked: schools.pdfProtection })
    .from(pdfEditions)
    .innerJoin(schools, eq(schools.id, pdfEditions.schoolId))
    .where(eq(pdfEditions.id, editionId))
    .limit(1)
  return row ?? null
}
