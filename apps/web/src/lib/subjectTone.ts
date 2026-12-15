/**
 * Tone of a subject by its position in the library (`--color-tone-*` in
 * `packages/ui/src/styles.css`). Position, not a hash of the id: with three
 * or four subjects a hash would often give two the same colour. Class names
 * are spelled out whole so Tailwind finds them.
 */
const TONES = [
  { dot: 'bg-tone-1', edge: 'border-l-tone-1' },
  { dot: 'bg-tone-2', edge: 'border-l-tone-2' },
  { dot: 'bg-tone-3', edge: 'border-l-tone-3' },
  { dot: 'bg-tone-4', edge: 'border-l-tone-4' },
  { dot: 'bg-tone-5', edge: 'border-l-tone-5' },
  { dot: 'bg-tone-6', edge: 'border-l-tone-6' },
] as const

export function subjectTone(index: number): (typeof TONES)[number] {
  return TONES[((index % TONES.length) + TONES.length) % TONES.length]!
}
