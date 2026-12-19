/// <reference path="../src/extract/pdfjs-worker.d.ts" />
import '../src/extract/uint8array-polyfill'
import { createElement } from 'react'
import { renderToBuffer } from '@react-pdf/renderer'
import QRCode from 'qrcode'
import { describe, expect, it } from 'vitest'
import { CopiesDocument, TestDocument } from '../src/pdf/TestDocument'
import { registerServerFonts } from '../src/pdf/node'
import {
  EDITION_ID_PATTERN,
  copyVariant,
  editionMark,
  guillochePaths,
  newEditionId,
  qrModules,
  qrSize,
  type PdfProtection,
} from '../src/pdf/protection'
import { buildVariant } from '../src/pdf/shuffle'
import type { RenderableTest } from '../src/schema/test'
import { makeItems, makeTemplate, makeTest, makeWorksheetItems } from './fixtures'

registerServerFonts()

const PROTECTION: PdfProtection = {
  editionId: 'TM-7K4P-29QX',
  schoolName: 'ZŠ Ukázková',
  verifyUrl: 'https://testmaker.example/vydani/TM-7K4P-29QX',
}

interface TextItem {
  str: string
  x: number
  y: number
  size: number
  /** Turned text (the diagonal watermark, microtext in the side margins). */
  turned: boolean
}

interface Parsed {
  pages: { width: number; height: number; items: TextItem[] }[]
  info: Record<string, unknown>
}

async function parse(props: RenderableTest | { copies: RenderableTest[] }): Promise<Parsed> {
  const element = 'copies' in props ? createElement(CopiesDocument, props) : createElement(TestDocument, props)
  const buffer = await renderToBuffer(element as never)
  // The legacy build: `getMetadata` in the standard one needs
  // `Map.getOrInsertComputed`, which the Node in CI does not have yet.
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.mjs'),
  ])
  const global = globalThis as { pdfjsWorker?: unknown }
  global.pdfjsWorker ??= worker
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), useSystemFonts: true }).promise
  const pages: Parsed['pages'] = []
  for (let n = 1; n <= doc.numPages; n += 1) {
    const page = await doc.getPage(n)
    const [, , width, height] = page.view as [number, number, number, number]
    const content = await page.getTextContent()
    const items = content.items
      .filter((item): item is typeof item & { str: string; transform: number[] } => 'str' in item && item.str.trim() !== '')
      .map((item) => {
        const [a, b, , d, x, y] = item.transform as [number, number, number, number, number, number]
        return {
          str: item.str,
          x: Math.round(x * 10) / 10,
          y: Math.round(y * 10) / 10,
          size: Math.round(Math.hypot(a, b) * 10) / 10,
          turned: Math.abs(b) > 0.01 || d < 0,
        }
      })
    pages.push({ width, height, items })
  }
  const { info } = await doc.getMetadata()
  return { pages, info: info as Record<string, unknown> }
}

/** Text the protection itself adds: watermark, microtext, the id in the footer. */
function isProtectionText(item: TextItem): boolean {
  return item.turned || item.size < 4 || item.str.includes(PROTECTION.editionId) || item.str.includes('TestMaker')
}

const base = (overrides: Partial<RenderableTest> = {}): RenderableTest => ({
  test: makeTest({ variants: 2 }),
  template: makeTemplate('klasicka'),
  items: makeItems(),
  variant: 'A',
  withKey: false,
  assets: {},
  ...overrides,
})

describe('edition id', () => {
  it('is opaque, readable and different every time', () => {
    const ids = new Set(Array.from({ length: 2000 }, () => newEditionId()))
    expect(ids.size).toBe(2000)
    for (const id of ids) {
      expect(id).toMatch(EDITION_ID_PATTERN)
      // Nothing a camera or OCR could mistake for another character.
      expect(id.slice(3)).not.toMatch(/[01OQIL]/)
    }
  })

  it('draws the same pattern for one edition and another for the next', () => {
    expect(guillochePaths('TM-7K4P-29QX')).toEqual(guillochePaths('TM-7K4P-29QX'))
    expect(guillochePaths('TM-7K4P-29QX')).not.toEqual(guillochePaths('TM-H3NW-8RDM'))
  })
})

describe('QR', () => {
  it('encodes exactly the notice URL', () => {
    const url = PROTECTION.verifyUrl!
    const expected = QRCode.create(url, { errorCorrectionLevel: 'M' })
    const text = (data: string | Uint8Array) => (typeof data === 'string' ? data : Buffer.from(data).toString())
    expect(expected.segments.map((segment) => text(segment.data as string | Uint8Array)).join('')).toBe(url)
    const modules = qrModules(url)!
    expect(modules).toHaveLength(expected.modules.size)
    expect(modules.flat().map(Number)).toEqual(Array.from(expected.modules.data))
    expect(qrModules('https://testmaker.example/vydani/TM-H3NW-8RDM')).not.toEqual(modules)
  })

  it('a code that cannot be encoded leaves the PDF without QR instead of failing', async () => {
    expect(qrModules('x'.repeat(5000))).toBeNull()
    const parsed = await parse(base({ protection: { ...PROTECTION, verifyUrl: 'x'.repeat(5000) } }))
    expect(parsed.pages.length).toBeGreaterThan(0)
    expect(parsed.pages[0]!.items.some((item) => item.str.includes(PROTECTION.editionId))).toBe(true)
  })

  it('fits the top margin or is left out', () => {
    expect(qrSize(42.5)).toBe(32.5)
    expect(qrSize(80)).toBe(40)
    expect(qrSize(25)).toBe(0)
  })
})

describe('protected PDF', () => {
  for (const scenario of [
    { name: 'variant A', props: base() },
    { name: 'variant B', props: base({ variant: 'B' }) },
    { name: 'with the answer key', props: base({ withKey: true }) },
    { name: 'teacher copy', props: base({ filled: true }) },
    { name: 'worksheet', props: base({ test: makeTest({ kind: 'pracovni_list' }), template: makeTemplate('pracovni-list'), items: makeWorksheetItems() }) },
    {
      name: 'template without a footer',
      props: base({ template: { ...makeTemplate('klasicka'), config: { ...makeTemplate('klasicka').config, footer: false } } }),
    },
  ]) {
    it(`${scenario.name}: content keeps every position, size and page`, async () => {
      const plain = await parse(scenario.props)
      const guarded = await parse({ ...scenario.props, protection: PROTECTION })

      expect(guarded.pages.length).toBe(plain.pages.length)
      guarded.pages.forEach((page, index) => {
        const before = plain.pages[index]!
        expect([page.width, page.height]).toEqual([before.width, before.height])
        // The footer line gains the id at its end — compare its start only.
        const strip = (items: TextItem[]) =>
          items.map((item) => ({ ...item, str: item.str.split(/\s*·\s*TM-/)[0]! })).filter((item) => !isProtectionText(item))
        expect(strip(page.items)).toEqual(strip(before.items))
      })
    })
  }

  it('carries the same id on every page — watermark, microtext, footer and metadata', async () => {
    const parsed = await parse(base({ withKey: true, protection: PROTECTION }))
    expect(parsed.pages.length).toBeGreaterThan(1)
    for (const page of parsed.pages) {
      const id = (predicate: (item: TextItem) => boolean) =>
        page.items.filter(predicate).some((item) => item.str.includes(PROTECTION.editionId))
      expect(id((item) => item.turned && item.size >= 8), 'watermark').toBe(true)
      expect(id((item) => item.size < 4), 'microtext').toBe(true)
      const ids = page.items.flatMap((item) => item.str.match(/TM-[2-9A-Z]{4}-[2-9A-Z]{4}/g) ?? [])
      expect(new Set(ids)).toEqual(new Set([PROTECTION.editionId]))
    }
    // Readable on a photo of any page: the footer on test pages, beside the QR
    // on the key page (no footer by design) — upright and at footer size.
    for (const page of parsed.pages) {
      expect(page.items.some((item) => !item.turned && item.size >= 8 && item.str.includes(PROTECTION.editionId))).toBe(true)
    }
    expect(String(parsed.info.Subject)).toContain(PROTECTION.editionId)
    expect(String(parsed.info.Keywords)).toContain(PROTECTION.editionId)
  })

  it('a template without a footer prints the id beside the QR, inside the top margin', async () => {
    const template = makeTemplate('klasicka')
    const noFooter = { ...template, config: { ...template.config, footer: false } }
    const parsed = await parse(base({ template: noFooter, protection: PROTECTION }))
    const marginTop = noFooter.config.page.marginTopMm * (72 / 25.4)
    for (const page of parsed.pages) {
      const label = page.items.find((item) => !item.turned && item.size >= 8 && item.str.includes(PROTECTION.editionId))
      expect(label).toBeDefined()
      // pdf.js measures from the bottom: the label's baseline lies within the top margin.
      expect(page.height - label!.y).toBeLessThan(marginTop)
    }
  })

  it('leaves variants A and B and their order untouched', () => {
    const test = makeTest({ variants: 2 })
    const order = (variant: 'A' | 'B') => buildVariant(makeItems(), variant, test.id, test.variantOptions).map((item) => item.id)
    expect(order('B')).not.toEqual(order('A'))
    expect(order('B')).toEqual(order('B'))
  })

  it('without protection the PDF has no edition id at all', async () => {
    const parsed = await parse(base())
    const text = parsed.pages.flatMap((page) => page.items.map((item) => item.str)).join(' ')
    expect(text).not.toMatch(/TM-[2-9A-Z]{4}-[2-9A-Z]{4}/)
    expect(parsed.info.Subject ?? '').toBe('')
  })
})

describe('unique copies', () => {
  const copyOf = (number: number, total: number, id: string): PdfProtection => ({
    editionId: id,
    schoolName: 'ZŠ Ukázková',
    verifyUrl: `https://testmaker.example/vydani/${id}`,
    copy: { number, total },
  })
  const IDS = ['TM-2345-6789', 'TM-ABCD-EFGH', 'TM-JKMN-PRST']

  it('the variants go A, B, A… when alternating, or stay as chosen', () => {
    expect([0, 1, 2, 3].map((index) => copyVariant('stridat', index))).toEqual(['A', 'B', 'A', 'B'])
    expect([0, 1].map((index) => copyVariant('B', index))).toEqual(['B', 'B'])
  })

  it('one file, each copy with its own id, QR mark and copy number — and each copy laid out like a single print', async () => {
    const copies = IDS.map((id, index) =>
      base({ variant: copyVariant('stridat', index), protection: copyOf(index + 1, IDS.length, id) }),
    )
    const all = await parse({ copies })
    const single = await parse(base({ protection: PROTECTION }))
    const perCopy = single.pages.length
    expect(all.pages).toHaveLength(perCopy * IDS.length)

    IDS.forEach((id, copy) => {
      const pages = all.pages.slice(copy * perCopy, (copy + 1) * perCopy)
      for (const page of pages) {
        const ids = page.items.flatMap((item) => item.str.match(/TM-[2-9A-Z]{4}-[2-9A-Z]{4}/g) ?? [])
        expect(new Set(ids)).toEqual(new Set([id]))
      }
      const footer = pages[0]!.items.find((item) => item.size === 8 && item.str.includes(id))
      expect(footer?.str).toContain(`kopie ${copy + 1}/${IDS.length}`)
    })

    // Copy 1 is variant A like the single print: the same content in the same places.
    const strip = (items: TextItem[]) =>
      items.map((item) => ({ ...item, str: item.str.split(/\s*·\s*TM-/)[0]! })).filter((item) => !isProtectionText(item))
    single.pages.forEach((page, index) => expect(strip(all.pages[index]!.items)).toEqual(strip(page.items)))
    // Copy 2 is variant B — its title says so.
    expect(all.pages[perCopy]!.items.some((item) => /\bB$/.test(item.str.trim()))).toBe(true)
    expect(String(all.info.Subject)).toContain('3 unikátní kopie')
  })

  it('a plain edition prints no copy number', () => {
    expect(editionMark(PROTECTION)).toBe(PROTECTION.editionId)
    expect(editionMark(copyOf(3, 25, 'TM-2345-6789'))).toBe('TM-2345-6789  ·  kopie 3/25')
  })
})
