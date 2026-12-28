/** Working with colours that end up on paper or on a slide. All are `#rrggbb`. */

const channels = (hex: string) => [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16))

/** `share` of `a` mixed into `b`. */
export function mix(a: string, b: string, share: number): string {
  const [from, to] = [channels(a), channels(b)]
  return `#${from.map((value, index) => Math.round(value * share + to[index]! * (1 - share)).toString(16).padStart(2, '0')).join('')}`
}

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((value) => {
    const share = value / 255
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

/** Contrast ratio of two colours as WCAG counts it. */
export function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light! + 0.05) / (dark! + 0.05)
}

/** The colour itself, or darkened just enough to be read as text on `paper`. */
export function readableOn(hex: string, paper = '#ffffff', ink = '#111111'): string {
  let result = hex
  for (let share = 0.95; contrast(result, paper) < 4.5 && share > 0; share -= 0.05) result = mix(hex, ink, share)
  return result
}
