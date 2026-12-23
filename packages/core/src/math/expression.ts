/**
 * Arithmetic typed by a teacher: `a * b`, `(a + b) / 2`, `√(a^2 + b^2)`. A small
 * parser of its own — the text is never run as code. Both decimal comma and
 * dot work, and so do the signs from Czech textbooks (`·`, `:`).
 */

type Token = { kind: 'number'; value: number } | { kind: 'name'; name: string } | { kind: 'sign'; sign: string }

const SIGNS: Record<string, string> = { '·': '*', '×': '*', '⋅': '*', ':': '/', '÷': '/', '−': '-', '–': '-' }

function tokenize(text: string): Token[] | null {
  const tokens: Token[] = []
  let rest = text.replace(/²/g, '^2').replace(/³/g, '^3').trim()
  while (rest) {
    const number = /^(\d+(?:[.,]\d+)?|[.,]\d+)/.exec(rest)
    const name = /^[\p{L}][\p{L}\d]*/u.exec(rest)
    if (number) tokens.push({ kind: 'number', value: Number(number[0].replace(',', '.')) })
    else if (name) tokens.push({ kind: 'name', name: name[0] })
    else {
      const sign = SIGNS[rest[0] as string] ?? (rest[0] as string)
      if (!'+-*/^()√'.includes(sign)) return null
      tokens.push({ kind: 'sign', sign })
    }
    rest = rest.slice((number ?? name)?.[0].length ?? 1).trimStart()
  }
  return tokens
}

/** Names in an expression that stand for a number to be filled in. */
export function expressionNames(text: string): string[] {
  const names = (tokenize(text) ?? []).flatMap((token) => (token.kind === 'name' ? [token.name] : []))
  return [...new Set(names)].filter((name) => !['pi', 'π', 'sqrt'].includes(name))
}

/** Value of an expression; `null` when it does not make sense or has no finite result. */
export function evaluate(text: string, values: Record<string, number> = {}): number | null {
  const tokens = tokenize(text)
  if (!tokens || tokens.length === 0 || tokens.length > 200) return null
  let at = 0
  const isSign = (...signs: string[]) => {
    const token = tokens[at]
    return token?.kind === 'sign' && signs.includes(token.sign) ? token.sign : null
  }
  const fail = (): never => {
    throw new SyntaxError()
  }

  const sum = (): number => {
    let value = product()
    for (let sign = isSign('+', '-'); sign; sign = isSign('+', '-')) {
      at += 1
      value = sign === '+' ? value + product() : value - product()
    }
    return value
  }
  const product = (): number => {
    let value = unary()
    for (let sign = isSign('*', '/'); sign; sign = isSign('*', '/')) {
      at += 1
      value = sign === '*' ? value * unary() : value / unary()
    }
    return value
  }
  const unary = (): number => {
    const sign = isSign('+', '-')
    if (!sign) return power()
    at += 1
    return sign === '-' ? -unary() : unary()
  }
  const power = (): number => {
    const base = atom()
    if (!isSign('^')) return base
    at += 1
    return base ** unary()
  }
  const atom = (): number => {
    const token = tokens[at]
    if (!token) return fail()
    at += 1
    if (token.kind === 'number') return token.value
    if (token.kind === 'name') {
      if (token.name === 'sqrt') return Math.sqrt(atom())
      const value = Object.hasOwn(values, token.name)
        ? values[token.name]
        : token.name === 'pi' || token.name === 'π' ? Math.PI : undefined
      return value ?? fail()
    }
    if (token.sign === '√') return Math.sqrt(atom())
    if (token.sign !== '(') return fail()
    const value = sum()
    if (!isSign(')')) return fail()
    at += 1
    return value
  }

  try {
    const value = sum()
    return at === tokens.length && Number.isFinite(value) ? value : null
  } catch {
    return null
  }
}
