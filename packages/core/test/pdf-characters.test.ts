import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FONT_FILES } from '../src/pdf/fonts'
import { FONT_DIR } from '../src/pdf/node'
import { SUPPORTED_RANGES } from '../src/pdf/supportedChars'

// The same fontkit react-pdf reads the fonts with; it is not our own dependency.
const fromCore = createRequire(import.meta.url)
const fromRenderer = createRequire(fromCore.resolve('@react-pdf/renderer'))
const fontkit = createRequire(fromRenderer.resolve('@react-pdf/font'))('fontkit') as {
  openSync(path: string): { characterSet: number[] }
}
const characters = (file: string) => new Set(fontkit.openSync(resolve(FONT_DIR, file)).characterSet)

describe('printable characters', () => {
  it('every one is in all text font styles or in the maths font', () => {
    const text = [...Object.values(FONT_FILES.NotoSans), ...Object.values(FONT_FILES.NotoSerif)].map(characters)
    const math = characters(FONT_FILES.NotoSansMath.regular)
    const missing: string[] = []
    for (const [from, to] of SUPPORTED_RANGES) {
      for (let code = from; code <= to; code += 1) {
        if (!math.has(code) && !text.every((font) => font.has(code))) missing.push(code.toString(16))
      }
    }
    expect(missing).toEqual([])
  })
})
