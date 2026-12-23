/** Unicode indices and the clean-up of formulas written the way models write them (LaTeX). */

const UPPER: Record<string, string> = {
  ...Object.fromEntries([...'0123456789+-=()n'].map((char, i) => [char, [...'⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿ'][i] as string])),
  '−': '⁻',
  a: 'ᵃ', b: 'ᵇ', c: 'ᶜ', d: 'ᵈ', k: 'ᵏ', m: 'ᵐ', x: 'ˣ', y: 'ʸ',
}
const LOWER: Record<string, string> = {
  ...Object.fromEntries([...'0123456789+-=()'].map((char, i) => [char, [...'₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎'][i] as string])),
  '−': '₋',
  a: 'ₐ', e: 'ₑ', k: 'ₖ', m: 'ₘ', n: 'ₙ', o: 'ₒ', p: 'ₚ', s: 'ₛ', t: 'ₜ', x: 'ₓ',
}

const convert = (text: string, map: Record<string, string>): string | null => {
  const out = [...text].map((char) => map[char])
  return out.length > 0 && out.every(Boolean) ? out.join('') : null
}

/** `2` → `²`; `null` when some character has no raised form. */
export const superscript = (text: string): string | null => convert(text, UPPER)
/** `2` → `₂`; `null` when some character has no lowered form. */
export const subscript = (text: string): string | null => convert(text, LOWER)

/** Powers typed as `10^3` or `x^{-1}` as raised characters. */
export function raisePowers(text: string): string {
  if (!text.includes('^')) return text
  return text.replace(/\^(?:\{([^{}]+)\}|([-+−]?\d+|n\b))/g, (whole, group?: string, bare?: string) =>
    superscript((group ?? bare ?? '').replace(/\s+/g, '')) ?? whole,
  )
}

const COMMANDS: Record<string, string> = {
  cdot: '·', times: '×', div: '÷', pm: '±', leq: '≤', le: '≤', geq: '≥', ge: '≥', neq: '≠', ne: '≠',
  approx: '≈', infty: '∞', rightarrow: '→', to: '→', Rightarrow: '⇒', rightleftharpoons: '⇌', circ: '°', degree: '°',
  angle: '∠', perp: '⊥', parallel: '∥', in: '∈', cap: '∩', cup: '∪', emptyset: '∅', triangle: '△',
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', Delta: 'Δ', varepsilon: 'ε', epsilon: 'ε', eta: 'η', theta: 'θ',
  lambda: 'λ', mu: 'μ', nu: 'ν', pi: 'π', rho: 'ρ', sigma: 'σ', Sigma: 'Σ', tau: 'τ', varphi: 'φ', phi: 'φ', omega: 'ω', Omega: 'Ω',
  quad: ' ', left: '', right: '', displaystyle: '',
}

/** Content of the braces starting at `open` and the index after them. */
function group(text: string, open: number): { body: string; end: number } | null {
  if (text[open] !== '{') return null
  let depth = 0
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1
    else if (text[i] === '}' && (depth -= 1) === 0) return { body: text.slice(open + 1, i), end: i + 1 }
  }
  return null
}

function convertCommands(text: string): string {
  let out = ''
  for (let i = 0; i < text.length; ) {
    const command = text[i] === '\\' ? /^\\([A-Za-z]+)/.exec(text.slice(i)) : null
    if (!command) {
      // `\,` and `\;` are thin spaces, `\%` a plain percent sign.
      if (text[i] === '\\' && /[,;: !%{}]/.test(text[i + 1] ?? '')) {
        out += text[i + 1] === '%' ? '%' : ' '
        i += 2
        continue
      }
      out += text[i]
      i += 1
      continue
    }
    const name = command[1] as string
    let next = i + command[0].length
    if (/^[dt]?frac$/.test(name)) {
      const top = group(text, next)
      const bottom = top ? group(text, top.end) : null
      if (top && bottom) {
        out += `{${convertCommands(top.body)}}/{${convertCommands(bottom.body)}}`
        i = bottom.end
        continue
      }
    }
    if (name === 'sqrt') {
      const cube = text.startsWith('[3]', next)
      const body = group(text, cube ? next + 3 : next)
      if (body) {
        out += `${cube ? '∛' : '√'}{${convertCommands(body.body)}}`
        i = body.end
        continue
      }
    }
    if (/^(text|mathrm|mathbf|operatorname)$/.test(name)) {
      const body = group(text, next)
      if (body) {
        out += convertCommands(body.body)
        i = body.end
        continue
      }
    }
    if (name in COMMANDS) {
      out += COMMANDS[name]
      // The space only ended the command; around a sign it is wanted, after a Greek letter not.
      if (text[next] === ' ' && /^\p{L}$/u.test(COMMANDS[name] ?? '') && /[\p{L}\d]/u.test(text[next + 1] ?? '')) next += 1
      i = next
      continue
    }
    out += command[0]
    i = next
  }
  return out
}

/**
 * Formulas from a model in the notation the app prints. Models are told to
 * write plain Unicode, yet fall back to LaTeX now and then; printed as is, a
 * pupil would read `\frac{1}{2}`. Text without such marks is returned as is.
 */
export function normalizeMath(text: string): string {
  if (!/[\\^$_]/.test(text)) return text
  let out = text
    // Dollars are formula marks only around something that looks like one, not in prices.
    .replace(/\$\$?([^$\n]*[\\^_=][^$\n]*)\$\$?/g, '$1')
    .replace(/\\[()[\]]/g, '')
  if (out.includes('\\')) out = convertCommands(out)
  out = raisePowers(out.replace(/\^\{?°\}?/g, '°'))
  // `H_2O`, `v_{0}`: an index sits right on a letter; a run of underscores is a blank to fill in.
  return out.replace(/(?<=[\p{L})\]])_(?:\{([^{}_]+)\}|(\d+))(?!_)/gu, (whole, braces?: string, digits?: string) =>
    subscript(braces ?? digits ?? '') ?? whole,
  )
}
