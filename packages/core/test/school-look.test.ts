import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { renderTestToDocx } from '../src/docx'
import { renderTestToBuffer } from '../src/pdf/node'
import { paginate } from '../src/pdf/estimate'
import { headerLogoSize } from '../src/pdf/layout'
import { applySchoolLook, BUILT_IN_TEMPLATES, contrast, DEFAULT_THEME, schoolLookSchema, templatesFor, type SchoolLook } from '../src/schema'
import type { RenderableTest } from '../src/schema/test'
import { makeItems, makeTemplate, makeTest, makeWorksheetItems, TALL_IMAGE_DATA_URL } from './fixtures'

/** Printed templates in the colours of a school. `RENDER_SAMPLES=1` writes them to `test/tmp`. */

const LOOK: SchoolLook = { brand: '#01608e', accent: '#ed942e', logo: { assetId: 'logo', ratio: 0.125 } }
const PLAIN_LOOK: SchoolLook = { ...LOOK, logo: null }

const renderable = (slug: string, look: SchoolLook | null, overrides: Partial<RenderableTest> = {}): RenderableTest => {
  const template = makeTemplate(slug)
  return {
    test: makeTest({ graded: slug === 'skola' }),
    template: { ...template, config: applySchoolLook(template.config, look) },
    items: slug === 'skola' ? makeItems() : makeWorksheetItems(),
    variant: 'A',
    withKey: false,
    assets: { logo: TALL_IMAGE_DATA_URL },
    ...overrides,
  }
}
/** Pictures in a PDF: each is an image object. */
const pictures = async (input: RenderableTest) =>
  ((await renderTestToBuffer(input)).toString('latin1').match(/\/Subtype \/Image/g) ?? []).length

describe('the school look', () => {
  it('colours only the templates made for it', () => {
    for (const { slug, config } of BUILT_IN_TEMPLATES) {
      const applied = applySchoolLook(config, LOOK)
      if (config.schoolLook === 'none') expect(applied, slug).toBe(config)
      else expect(applied, slug).toMatchObject({ schoolLook: 'set', theme: { accent: '#01608e' }, header: { logo: LOOK.logo } })
    }
  })

  it('a school without a look prints them plainly', () => {
    expect(applySchoolLook(makeTemplate('skola').config, null).theme).toMatchObject({
      accent: DEFAULT_THEME.accent,
      accentSoft: DEFAULT_THEME.accentSoft,
    })
  })

  it('a pale colour is darkened until it reads on paper, a dark one stays', () => {
    const accent = (brand: string) => applySchoolLook(makeTemplate('skola').config, { ...LOOK, brand }).theme.accent
    expect(contrast(accent('#ffe600'), '#ffffff')).toBeGreaterThanOrEqual(4.5)
    expect(contrast(accent('#ffffff'), '#ffffff')).toBeGreaterThanOrEqual(4.5)
    expect(accent('#01608e')).toBe('#01608e')
  })

  it('is offered only once filled in, except to a test that already uses it', () => {
    const templates = (look: SchoolLook | null) =>
      BUILT_IN_TEMPLATES.map((item) => ({ id: item.slug, config: applySchoolLook(item.config, look) }))
    const ids = (look: SchoolLook | null, currentId?: string) => templatesFor(templates(look), 'pisemka', currentId).map(({ id }) => id)
    expect(ids(null)).toEqual(['klasicka', 'kompaktni'])
    expect(ids(null, 'skola')).toEqual(['klasicka', 'kompaktni', 'skola'])
    expect(ids(LOOK)).toEqual(['klasicka', 'kompaktni', 'skola'])
    // The default template (the first one) does not change with the look.
    expect(templatesFor(templates(LOOK), 'pracovni_list')[0]?.id).toBe('list-slunicko')
  })

  it('refuses anything but colours', () => {
    for (const brand of ['red', '#fff', 'url(x)', '#01608e;'])
      expect(schoolLookSchema.safeParse({ ...LOOK, brand }).success, brand).toBe(false)
  })
})

describe('the logo in the header', () => {
  it('fits its box whatever its shape', () => {
    for (const ratio of [0.1, 1, 1.12, 10]) {
      const { width, height } = headerLogoSize(ratio)
      expect(width).toBeLessThanOrEqual(96)
      expect(height).toBeLessThanOrEqual(42)
      expect(width / height).toBeCloseTo(ratio)
    }
  })

  it.each(['skola', 'list-skola'])('is in the PDF and the Word file of %s', async (slug) => {
    expect(await pictures(renderable(slug, LOOK))).toBe((await pictures(renderable(slug, PLAIN_LOOK))) + 1)
    const zip = await JSZip.loadAsync(await renderTestToDocx(renderable(slug, LOOK)))
    expect(zip.file(/^word\/media\//)).toHaveLength(1)
    expect(await zip.file('word/document.xml')!.async('string')).toContain('01608E')
  })

  it('a logo that is gone does not stop the print', async () => {
    const without = renderable('skola', LOOK, { assets: {} })
    expect(await pictures(without)).toBe(await pictures(renderable('skola', PLAIN_LOOK)))
    expect((await JSZip.loadAsync(await renderTestToDocx(without))).file(/^word\/media\//)).toHaveLength(0)
  })

  it('takes its room in the page estimate', () => {
    const { config } = renderable('skola', LOOK).template
    const items = Array.from({ length: 12 }, () => makeItems()).flat()
    const first = (logo: SchoolLook['logo']) => paginate(items, { ...config, header: { ...config.header, logo } })[0]!.length
    expect(first({ assetId: 'logo', ratio: 1 })).toBeLessThanOrEqual(first(null))
  })
})

it.runIf(process.env.RENDER_SAMPLES)('writes samples', async () => {
  const out = resolve(import.meta.dirname, 'tmp')
  mkdirSync(out, { recursive: true })
  for (const slug of ['skola', 'list-skola']) {
    writeFileSync(resolve(out, `${slug}.pdf`), await renderTestToBuffer(renderable(slug, LOOK)))
    writeFileSync(resolve(out, `${slug}.docx`), await renderTestToDocx(renderable(slug, LOOK)))
  }
})
