import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import JSZip from 'jszip'
import { JSDOM } from 'jsdom'
import { beforeAll, describe, expect, it } from 'vitest'
import { extractPptx } from '../src/extract'
import { contrast } from '../src/schema/colors'
import { deckSchema, deckThemeSchema, DEFAULT_DECK_THEME, droppedSlides, palette, renderDeck, textOn, type DeckInput } from '../src/slides'

beforeAll(() => {
  globalThis.DOMParser = new JSDOM().window.DOMParser
})

const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

/** Every kind of slide at once; also the sample for looking at (`RENDER_SAMPLES=1`). */
const DECK: DeckInput = {
  title: 'Savci',
  subtitle: 'Přírodopis, 7. ročník',
  school: 'Ukázková škola',
  slides: [
    { kind: 'goals', title: 'Co se dnes naučíme', items: ['Podle čeho poznáme savce', 'Jak savci pečují o mláďata', 'Čím se liší šelmy a hlodavci'], origin: { kind: 'kept', slides: [1] } },
    { kind: 'section', title: 'Stavba těla' },
    { kind: 'points', title: 'Společné znaky savců', items: ['Mláďata sají mateřské mléko', 'Tělo většiny druhů kryje srst', 'Mají stálou tělesnou teplotu', 'Dýchají plícemi, i ti, kdo žijí ve vodě'], notes: 'Zeptat se, proč velryba není ryba.', origin: { kind: 'kept', slides: [2, 3] } },
    { kind: 'terms', title: 'Důležité pojmy', terms: [{ term: 'Bránice', meaning: 'Plochý sval mezi hrudní a břišní dutinou, který pomáhá dýchat' }, { term: 'Placenta', meaning: 'Orgán, přes který plod v těle matky dostává kyslík a živiny' }, { term: 'Srst', meaning: 'Chlupy tvořené rohovinou, chrání před chladem' }] },
    { kind: 'steps', title: 'Jak se savec nadechne', steps: [{ heading: 'Stah', text: 'Bránice se stáhne a klesne' }, { heading: 'Rozšíření', text: 'Hrudní dutina se zvětší' }, { heading: 'Nádech', text: 'Vzduch proudí do plic' }] },
    { kind: 'section', title: 'Šelmy a hlodavci' },
    { kind: 'compare', title: 'V čem se liší', columns: [{ heading: 'Šelmy', items: ['Velké špičáky a trháky', 'Živí se hlavně masem', 'Liška, rys, kočka'] }, { heading: 'Hlodavci', items: ['Hlodáky, které stále dorůstají', 'Živí se hlavně rostlinami', 'Myš, veverka, bobr'] }] },
    { kind: 'table', title: 'Zástupci v české přírodě', head: ['Druh', 'Řád', 'Kde žije', 'Potrava'], rows: [['Liška obecná', 'šelmy', 'les i okolí měst', 'hraboši, plody'], ['Bobr evropský', 'hlodavci', 'řeky a rybníky', 'kůra, byliny'], ['Ježek západní', 'hmyzožravci', 'zahrady, křoviny', 'hmyz, žížaly']] },
    { kind: 'fact', title: 'Obr mezi živočichy', text: 'Plejtvák obrovský je největší známý živočich. Dorůstá délky přes 25 metrů, a přitom se živí drobnými korýši.', origin: { kind: 'added', source: 'ukázkový zdroj' } },
    { kind: 'question', title: 'Proč netopýr není pták, když umí létat?', answer: 'Má srst, rodí živá mláďata a krmí je mlékem.' },
    { kind: 'summary', title: 'Co si odnést', items: ['Savce spojuje mateřské mléko', 'Chrup prozradí, čím se zvíře živí', 'Savci žijí na souši, ve vodě i ve vzduchu'], origin: { kind: 'updated', slides: [5], change: 'doplněn život ve vzduchu.', source: 'ukázkový zdroj' } },
  ],
}

describe('renderDeck', () => {
  it('writes a file that reads back in order, with notes saying where slides come from', async () => {
    const { text, pageCount } = await extractPptx(await renderDeck(DECK))
    expect(pageCount).toBe(DECK.slides.length + 1)
    expect(text).toContain('— Slide 1 —\n## Savci')
    expect(text).toContain('## Společné znaky savců\nMláďata sají mateřské mléko')
    expect(text).toContain('Liška obecná | šelmy')
    expect(text).toContain('Z původní prezentace, snímek 2, 3.')
    expect(text).toContain('Nově doplněno, před hodinou ověř.')
    expect(text).toContain('Aktualizováno: doplněn život ve vzduchu.')
    expect(text).toContain('Poznámky: Odpověď: Má srst')
  })

  it("puts the school's colours into the palette and nowhere else", async () => {
    const theme = deckThemeSchema.parse({ name: 'Škola & "spol."', brand: '#1f4e9e', accent: '#ffd200' })
    const zip = await JSZip.loadAsync(await renderDeck(DECK, theme))
    const parse = async (path: string) => {
      const doc = new DOMParser().parseFromString(await zip.file(path)!.async('string'), 'application/xml')
      expect(doc.querySelector('parsererror'), path).toBeNull()
      return doc
    }
    const main = await parse('ppt/theme/theme1.xml')
    expect(main.getElementsByTagName('a:clrScheme')[0]!.getAttribute('name')).toBe('Škola & "spol."')
    expect(main.getElementsByTagName('a:accent1')[0]!.innerHTML).toContain('1F4E9E')
    // A colour written into a slide would stay when the teacher changes the palette.
    for (const path of Object.keys(zip.files).filter((name) => /^ppt\/(slides|slideLayouts)\/[^/]+\.xml$/.test(name))) {
      expect((await parse(path)).getElementsByTagName('a:srgbClr'), path).toHaveLength(0)
    }
  })

  it('keeps both the logo and the picture of a slide', async () => {
    const image = { data: `data:image/png;base64,${PIXEL}`, width: 1, height: 1 }
    const theme = deckThemeSchema.parse({ name: 'x', brand: '#01608e', accent: '#ed942e', logo: image })
    const file = await renderDeck({ title: 'Savci', slides: [{ kind: 'points', title: 'Liška', items: ['Šelma'], image: { ...image, alt: 'Liška', credit: 'Foto: škola' } }] }, theme)
    const zip = await JSZip.loadAsync(file)
    const pictures = await Promise.all(zip.file(/^ppt\/media\/.+/).map(async (entry) => (await entry.async('uint8array')).length))
    expect(pictures.filter((size) => size > 0)).toHaveLength(2)
  })

  it('a wide font is set smaller, so the text still fits', async () => {
    const sizes = async (bodyFont: string) => {
      const file = await renderDeck(DECK, deckThemeSchema.parse({ name: 'x', brand: '#01608e', accent: '#ed942e', bodyFont }))
      const xml = await (await JSZip.loadAsync(file)).file('ppt/slides/slide4.xml')!.async('string')
      return [...xml.matchAll(/ sz="(\d+)"/g)].map((match) => Number(match[1]))
    }
    const calibri = await sizes('Calibri')
    const scaled = (scale: number) => calibri.map((size) => Math.round((size * scale) / 100) * 100)
    expect(calibri.length).toBeGreaterThan(0)
    expect(await sizes('Tahoma')).toEqual(scaled(0.88))
    expect(await sizes('Neznámé písmo')).toEqual(scaled(0.8))
  })

  it('refuses more than fits a slide', async () => {
    const items = Array.from({ length: 7 }, () => 'Bod')
    const refused = (slide: DeckInput['slides'][number]) => expect(renderDeck({ ...DECK, slides: [slide] })).rejects.toThrow()
    await refused({ kind: 'points', title: 'Moc', items })
    await refused({ kind: 'table', title: 'Neúplná', head: ['A', 'B'], rows: [['jen jedna']] })
    await refused({ kind: 'table', title: 'Dlouhá', head: Array(5).fill('A'), rows: [Array(5).fill('x'.repeat(25))] })
    await refused({ kind: 'compare', title: 'Dlouhá', columns: Array(3).fill({ heading: 'A', items: ['x'.repeat(56)] }) })
  })
})

describe('theme', () => {
  it.each(['#1f4e9e', '#ffd200', '#7ab800', '#e2001a', '#0d7355', '#ffffff'])('text stays readable with the brand colour %s', (brand) => {
    const theme = deckThemeSchema.parse({ name: 'x', brand, accent: '#ffd200' })
    const colors = palette(theme)
    const onBrand = textOn(brand, theme) === 'bg1' ? theme.paper : theme.ink
    expect(contrast(brand, onBrand)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(colors.accent3, theme.paper)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(colors.dk1, colors.accent4)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(colors.dk2, colors.lt2)).toBeGreaterThanOrEqual(4.5)
  })
})

it('names the older slides nobody carried on', () => {
  expect(droppedSlides(deckSchema.parse(DECK), 6)).toEqual([4, 6])
})

it.runIf(process.env.RENDER_SAMPLES)('samples to look at', async () => {
  const out = resolve(import.meta.dirname, 'tmp')
  mkdirSync(out, { recursive: true })
  writeFileSync(resolve(out, 'slides.pptx'), await renderDeck(DECK, DEFAULT_DECK_THEME))
  const long = (max: number) => 'Savci patří k obratlovcům a obývají téměř všechna prostředí naší planety od pólů až po rovník '.repeat(3).slice(0, max).trim()
  const slides: DeckInput['slides'] = [
    { kind: 'goals', title: long(80), items: Array(4).fill(long(110)) },
    { kind: 'points', title: long(80), items: Array(6).fill(long(140)) },
    { kind: 'points', title: 'S obrázkem', items: Array(4).fill(long(100)), image: { data: `data:image/png;base64,${PIXEL}`, width: 400, height: 300, alt: 'Obrázek', credit: 'Foto: autor' } },
    { kind: 'compare', title: 'Tři sloupce', columns: Array(3).fill({ heading: long(22), items: Array(5).fill(long(55)) }) },
    { kind: 'compare', title: 'Dva sloupce', columns: Array(2).fill({ heading: long(22), items: Array(5).fill(long(90)) }) },
    { kind: 'table', title: 'Velká tabulka', head: Array(5).fill(long(24)), rows: Array(6).fill(Array(5).fill(long(24))) },
    { kind: 'table', title: 'Tři sloupce', head: Array(3).fill(long(45)), rows: Array(5).fill(Array(3).fill(long(45))) },
    { kind: 'steps', title: 'Pět kroků', steps: Array(5).fill({ heading: long(22), text: long(90) }) },
    { kind: 'steps', title: 'Čtyři kroky', steps: Array(4).fill({ heading: long(22), text: long(90) }) },
    { kind: 'terms', title: 'Čtyři pojmy', terms: Array(4).fill({ term: long(24), meaning: long(150) }) },
    { kind: 'fact', title: long(45), text: long(260) },
    { kind: 'question', title: long(80), answer: 'Ano.' },
    { kind: 'summary', title: 'Pět vět', items: Array(5).fill(long(110)) },
    { kind: 'section', title: long(80) },
  ]
  writeFileSync(resolve(out, 'slides-full.pptx'), await renderDeck({ title: long(70), subtitle: long(120), slides }))
  writeFileSync(resolve(out, 'slides-yellow.pptx'), await renderDeck(DECK, deckThemeSchema.parse({ name: 'Žlutá', brand: '#ffcc00', accent: '#1f4e9e' })))
})
