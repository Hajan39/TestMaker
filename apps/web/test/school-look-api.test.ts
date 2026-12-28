import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { and, eq } from 'drizzle-orm'
import type { SchoolLook } from '@testmaker/core/schema'
import { auditLog, db, schools, templates, users } from '@/db'
import { seedTemplates } from '@/db/templates'
import { saveAsset } from '@/lib/assets'
import { newId } from '@/lib/ids'
import { insertPuzzle, loadRenderablePuzzle } from '@/lib/puzzles'
import { loadSchoolLook } from '@/lib/schools'
import { loadTemplates } from '@/lib/templates'
import { loadRenderableTest } from '@/lib/tests'
import { GET as preview } from '@/app/api/templates/[id]/preview/route'
import { PUT } from '@/app/api/sprava/vzhled/route'
import { POST as createTest } from '@/app/api/tests/route'
import { ACCOUNT, jsonReq, seedAccount } from './helpers'
import { TEST_SCHOOL_ID } from './setup'

/** The school's colours and logo: saved by its manager, printed by its templates. */

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const COLORS: SchoolLook = { brand: '#01608e', accent: '#ed942e', logo: null }
const put = (look: unknown) => PUT(jsonReq('/api/sprava/vzhled', 'PUT', { look }))
const logoOf = async (schoolId = TEST_SCHOOL_ID) => ({
  assetId: await saveAsset({ ...ACCOUNT, schoolId }, { mimeType: 'image/png', bytes: PNG }),
  ratio: 1,
})
async function otherSchool() {
  const id = newId()
  await db.insert(schools).values({ id, name: 'Jiná škola', slug: id })
  return id
}
const templateId = async (slug: string) => {
  const [row] = await db
    .select({ id: templates.id })
    .from(templates)
    .where(and(eq(templates.schoolId, TEST_SCHOOL_ID), eq(templates.slug, slug)))
  return row!.id
}

beforeEach(async () => {
  await seedTemplates(db, TEST_SCHOOL_ID)
  await db.update(schools).set({ look: null })
  await db.delete(auditLog)
})
afterEach(() => {
  vi.unstubAllEnvs()
})

describe('saving the look', () => {
  it('a manager stores colours with a logo and removes them, both audited', async () => {
    const look = { ...COLORS, logo: await logoOf() }
    const saved = await put(look)
    expect(saved.status).toBe(200)
    expect(await saved.json()).toEqual({ look })
    expect((await put(null)).status).toBe(200)
    expect(await loadSchoolLook(ACCOUNT)).toBeNull()
    const actions = await db.select({ action: auditLog.action }).from(auditLog)
    expect(actions.map(({ action }) => action).sort()).toEqual(['vzhled-odebran', 'vzhled-upraven'])
  })

  it('refuses a broken colour and a logo that is not of this school', async () => {
    await put(COLORS)
    expect((await put({ ...COLORS, brand: 'modrá' })).status).toBe(400)
    const foreign = await put({ ...COLORS, logo: await logoOf(await otherSchool()) })
    expect(foreign.status).toBe(400)
    expect(await foreign.json()).toEqual({ error: 'Logo se nenašlo. Vlož ho prosím znovu.' })
    expect(await loadSchoolLook(ACCOUNT)).toEqual(COLORS)
  })

  it('a teacher may not change it', async () => {
    vi.stubEnv('E2E_UZIVATEL', (await seedAccount({ role: 'ucitelka' })).userId)
    expect((await put(COLORS)).status).toBe(403)
    vi.unstubAllEnvs()
    expect(await loadSchoolLook(ACCOUNT)).toBeNull()
  })

  it('a manager of another school changes only their own', async () => {
    const schoolId = await otherSchool()
    const manager = newId()
    await db.insert(users).values({ id: manager, schoolId, email: `${manager}@localhost`, name: 'Správce jinde', role: 'spravce' })
    vi.stubEnv('E2E_UZIVATEL', manager)
    expect((await put(COLORS)).status).toBe(200)
    vi.unstubAllEnvs()
    expect(await loadSchoolLook({ schoolId })).toEqual(COLORS)
    expect(await loadSchoolLook(ACCOUNT)).toBeNull()
  })
})

describe('printing in the look', () => {
  it('only the school templates take the colours', async () => {
    const accents = async () =>
      Object.fromEntries((await loadTemplates(ACCOUNT)).map(({ id, config }) => [id, [config.schoolLook, config.theme.accent]]))
    const [school, classic] = [await templateId('skola'), await templateId('klasicka')]
    expect((await accents())[school]).toEqual(['unset', '#111111'])
    await put(COLORS)
    expect((await accents())[school]).toEqual(['set', '#01608e'])
    expect((await accents())[classic]).toEqual(['none', '#111111'])
  })

  it('a test, a puzzle and the preview carry the logo; without a look the test still prints', async () => {
    const look = { ...COLORS, logo: await logoOf() }
    await put(look)
    const template = await templateId('skola')
    const created = await createTest(jsonReq('/api/tests', 'POST', { title: 'Školní', templateId: template, header: {}, items: [] }))
    const { id } = (await created.json()) as { id: string }
    const print = () => loadRenderableTest(ACCOUNT, id, { variant: 'A', withKey: false })
    const printed = await print()
    expect(printed?.template.config.header.logo).toEqual(look.logo)
    expect(printed?.assets[look.logo.assetId]).toBe(`data:image/png;base64,${PNG.toString('base64')}`)

    const { id: puzzleId } = await insertPuzzle(
      ACCOUNT,
      { kind: 'cryptogram', title: 'Tajenka', instructions: '', entries: [
          { word: 'list', clue: 'Roste na stromě' },
          { word: 'kořen', clue: 'Je pod zemí' },
          { word: 'květ', clue: 'Láká včely' },
        ], payload: { phrase: 'list', seed: 'a' } },
      { topicId: null },
    )
    const puzzle = await loadRenderablePuzzle(ACCOUNT, puzzleId, { withKey: false, templateId: template })
    expect(Object.keys(puzzle!.assets)).toEqual([look.logo.assetId])

    const pdf = await preview(new Request('http://x/preview'), { params: Promise.resolve({ id: template }) })
    expect(Buffer.from(await pdf.arrayBuffer()).toString('latin1')).toContain('/Subtype /Image')

    await put(null)
    const plain = await print()
    expect(plain?.template.config).toMatchObject({ schoolLook: 'unset', theme: { accent: '#111111' }, header: { logo: null } })
    expect(plain?.assets).toEqual({})
  })
})
