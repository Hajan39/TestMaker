/**
 * The address a public request came from — used only to slow a flood down and
 * to fold reloads into one event, always inside a keyed hash, never stored
 * and never to tell pupils apart.
 *
 * `x-forwarded-for` is whatever the sender wrote unless a proxy we trust
 * replaced it, so which value to believe depends on where we run:
 *
 * - On Vercel the platform overwrites the forwarding headers with the address
 *   it saw itself; `x-vercel-forwarded-for` and `x-real-ip` carry the same and
 *   cannot be set from outside.
 * - Elsewhere (a reverse proxy in front of `next start`) each proxy appends
 *   the address it saw, so only the last entry was written by our own proxy —
 *   everything before it is the sender's claim.
 *
 * A host with no proxy at all passes the sender's header through; the
 * per-edition limits in the database hold there regardless of the address.
 */
export function clientAddress(
  headers: Pick<Headers, 'get'>,
  env: Record<string, string | undefined> = process.env,
): string | null {
  const list = (name: string) =>
    (headers.get(name) ?? '')
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
  const candidate = env.VERCEL
    ? (list('x-vercel-forwarded-for')[0] ?? list('x-real-ip')[0] ?? list('x-forwarded-for')[0])
    : (list('x-forwarded-for').at(-1) ?? list('x-real-ip')[0])
  // An address is short; anything else is junk that must not become a key.
  return candidate && candidate.length <= 64 && /^[0-9a-fA-F.:]+$/.test(candidate) ? candidate.toLowerCase() : null
}
