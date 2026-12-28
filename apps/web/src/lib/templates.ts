import 'server-only'
import { and, asc, eq } from 'drizzle-orm'
import { applySchoolLook, templateConfigSchema, type SchoolLook, type Template } from '@testmaker/core/schema'
import { db, templates } from '@/db'
import { loadSchoolLook } from './schools'
import { inSchool, type Scope } from './user'

/**
 * Templates of the school, always with the school's look already in them —
 * the PDF, Word and the page in the builder then draw the same thing and none
 * of them needs to know where the colours came from.
 */

const toTemplate = (row: typeof templates.$inferSelect, look: SchoolLook | null): Template => ({
  id: row.id,
  name: row.name,
  description: row.description,
  config: applySchoolLook(templateConfigSchema.parse(row.config), look),
  builtIn: row.builtIn,
})

export async function loadTemplates(scope: Scope): Promise<Template[]> {
  const [rows, look] = await Promise.all([
    db.select().from(templates).where(inSchool(scope, templates)).orderBy(asc(templates.position), asc(templates.name)),
    loadSchoolLook(scope),
  ])
  return rows.map((row) => toTemplate(row, look))
}

export async function loadTemplate(scope: Scope, id: string): Promise<Template | null> {
  const [[row], look] = await Promise.all([
    db.select().from(templates).where(and(inSchool(scope, templates), eq(templates.id, id))).limit(1),
    loadSchoolLook(scope),
  ])
  return row ? toTemplate(row, look) : null
}

/** Ids of the images a template prints by itself (the school's logo). */
export const templateImages = ({ config }: Pick<Template, 'config'>): string[] =>
  config.header.logo ? [config.header.logo.assetId] : []
