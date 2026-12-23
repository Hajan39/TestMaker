/**
 * Fractions and roots inside ordinary text. The notation is one a teacher can
 * read in a plain field: `{1}/{2}` is a fraction, `√{x + 1}` a root over the
 * whole expression, `∛{27}` a cube root. Everything else — indices, Greek
 * letters, signs — is a plain Unicode character and needs no notation.
 */

export type MathNode =
  | { kind: 'text'; text: string }
  | { kind: 'fraction'; top: MathNode[]; bottom: MathNode[] }
  | { kind: 'root'; sign: '√' | '∛'; body: MathNode[] }

/** Cheap test before parsing: nearly all texts hold no formula. */
export function hasMath(text: string): boolean {
  return /[√∛]\{|\}\s*\/\s*\{/.test(text)
}

/** Index of the brace closing the one at `open`, or -1. */
function closing(text: string, open: number): number {
  let depth = 0
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1
    else if (text[i] === '}' && (depth -= 1) === 0) return i
  }
  return -1
}

/** Text split into plain parts, fractions and roots. Unfinished notation stays as typed. */
export function parseMath(text: string): MathNode[] {
  if (!hasMath(text)) return text ? [{ kind: 'text', text }] : []
  const nodes: MathNode[] = []
  let plain = ''
  const push = (node: MathNode) => {
    if (plain) nodes.push({ kind: 'text', text: plain })
    plain = ''
    nodes.push(node)
  }
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i] as string
    if ((char === '√' || char === '∛') && text[i + 1] === '{') {
      const end = closing(text, i + 1)
      if (end > i + 2) {
        push({ kind: 'root', sign: char, body: parseMath(text.slice(i + 2, end)) })
        i = end
        continue
      }
    }
    if (char === '{') {
      const end = closing(text, i)
      const slash = end === -1 ? null : /^\s*\/\s*\{/.exec(text.slice(end + 1))
      if (slash && end > i + 1) {
        const open = end + slash[0].length
        const last = closing(text, open)
        if (last > open + 1) {
          push({ kind: 'fraction', top: parseMath(text.slice(i + 1, end)), bottom: parseMath(text.slice(open + 1, last)) })
          i = last
          continue
        }
      }
    }
    plain += char
  }
  if (plain) nodes.push({ kind: 'text', text: plain })
  return nodes
}

const simple = (text: string): boolean => /^[\p{L}\p{N}.,²³]*$/u.test(text)
const wrapped = (text: string): string => (simple(text) ? text : `(${text})`)

/** One-line form for lists, search results and screen readers: `1/2`, `√(x + 1)`. */
export function plainMath(text: string): string {
  if (!hasMath(text)) return text
  const flat = (nodes: MathNode[]): string =>
    nodes
      .map((node) => {
        if (node.kind === 'text') return node.text
        if (node.kind === 'root') return `${node.sign}${wrapped(flat(node.body))}`
        return `${wrapped(flat(node.top))}/${wrapped(flat(node.bottom))}`
      })
      .join('')
  return flat(parseMath(text))
}
