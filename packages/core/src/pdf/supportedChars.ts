/**
 * Characters above U+024F that can be printed: every style of NotoSans and
 * NotoSerif has them, or NotoSansMath steps in (see `FONT_FILES`). Greek,
 * Cyrillic, phonetics, sub- and superscripts, arrows and maths symbols.
 * Hexadecimal ranges; `test/pdf-characters.test.ts` checks them against the
 * font files, so a changed font cannot silently print empty boxes.
 */
const RANGES = `
  250-377 37a-37f 384-38a 38c 38e-3a1 3a3-3e1 3f0-52f 1ab0-1ac0 1ac5 1ac7-1ace 1c80-1c88 1d00-1df9
  1dfb-1f15 1f18-1f1d 1f20-1f45 1f48-1f4d 1f50-1f57 1f59 1f5b 1f5d 1f5f-1f7d 1f80-1fb4 1fb6-1fc4
  1fc6-1fd3 1fd6-1fdb 1fdd-1fef 1ff2-1ff4 1ff6-1ffe 2000-200a 2010-2027 202f-205f 2070-2071 2074-208e
  2090-209c 20a0-20bf 20d0-20df 20e1 20e4-20f0 2100-215f 2184 2189 2190-2300 2302 2305-2306 2308-230b
  2310-2313 2317 2319 231c-2323 232c 2332 2336-237a 237c 2394-2395 239b-23b9 23ce 23d0 23dc-23e7
  2422-2423 2474-2475 2500 2506 250c 2510 2514 2518 2550 2571-2572 2577 2580 2584 2588 258c 2590-2593
  25a0-25ff 2605-2606 2609 2621 263b-263e 2640 2642 2660-2667 2669-266f 267e 2680-2689 26a5 26aa-26ac
  26b2 2713 2720 272a 2736 2739 273d 2772-2773 279b 27c0-27ff 2900-2b04 2b0e-2b4c 2b50-2b54 2bfe
  2c60-2c7f 2de0-2e5d
`

export const SUPPORTED_RANGES: [number, number][] = RANGES.trim()
  .split(/\s+/)
  .map((range) => {
    const [from, to = from] = range.split('-')
    return [parseInt(from as string, 16), parseInt(to as string, 16)]
  })

export function isPrintable(codePoint: number): boolean {
  if (codePoint < 0x250) return true
  let low = 0
  let high = SUPPORTED_RANGES.length - 1
  while (low <= high) {
    const middle = (low + high) >> 1
    const [from, to] = SUPPORTED_RANGES[middle] as [number, number]
    if (codePoint < from) high = middle - 1
    else if (codePoint > to) low = middle + 1
    else return true
  }
  return false
}
